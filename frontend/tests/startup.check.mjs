// Dev-only headless-Chrome self-check for startup rendering, hidden-preview
// skipping, preview caching, editor selection visibility, and fenced-code copy.
// Prerequisite: `npm run build` must have produced dist/.
import { runHeadlessCheck } from './headless.mjs';
import { runtimeStub } from './mygo-runtime.stub.mjs';

const startupDoc = '# word\n';
const stateScript = `<script>
function delay(value) {
  return new Promise((resolve) => setTimeout(() => resolve(value), 20));
}
window.__startup = {
  renderInputs: [],
  cssCalls: 0,
  dirtyCalls: [],
  clip: '',
  loadCalls: 0,
  saveDialogCalls: 0,
  loadPaths: [],
  openPath: 'cancel.md',
  rejectLoad: false,
  settingsStart: 0,
  settingsDone: 0,
  startupStart: 0,
  startupDone: 0,
  showCalls: 0,
  showAt: 0,
  editorAtShow: false,
  themeAtShow: '',
  windowState: null,
};
const state = window.__startup;
</script>`;
const stubs = stateScript + runtimeStub(`{
  'App.ForceQuit': () => {},
  'App.GetCSS': () => { state.cssCalls++; return 'body { color: red; }'; },
  'App.GetSettings': () => {
    state.settingsStart = performance.now();
    return delay({ theme:'dark', wrap:true, math:true, previewFont:'Cascadia Code', windowWidth:1280, windowHeight:800, windowMaximized:false }).then((value) => {
      state.settingsDone = performance.now();
      return value;
    });
  },
  'App.GetStartupFile': () => {
    state.startupStart = performance.now();
    return delay('startup.md').then((value) => {
      state.startupDone = performance.now();
      return value;
    });
  },
  'App.LoadFile': (path) => {
    state.loadCalls++;
    state.loadPaths.push(path);
    if (state.rejectLoad) return Promise.reject(new Error('drop read failed'));
    return path === 'startup.md' ? ${JSON.stringify(startupDoc)} : '# opened\\n';
  },
  'App.SaveFile': () => {},
  'App.SaveFileDialog': () => { state.saveDialogCalls++; return ''; },
  'App.OpenFileDialog': () => state.openPath,
  'App.Render': (md) => {
    state.renderInputs.push(md);
    return '<div class="md-line" data-line="1"><pre class="chroma"><code>copy me\\n</code></pre><button class="copy-code-btn" type="button" aria-label="复制代码" title="复制代码"><svg class="copy-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 3.5V2.5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 1.5 2.5v6a1.5 1.5 0 0 0 1.5 1.5h1"/></svg><svg class="copied-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13.25 4.75L6 12l-3.25-3.25"/></svg></button></div>';
  },
  'App.SetClipboard': (text) => { state.clip = text; },
  'App.SetWindowState': (w, h, m) => { state.windowState = { w, h, m }; },
  'App.SetDirty': (value) => { state.dirtyCalls.push(value); },
  'App.SetTheme': () => {},
  'App.SetWrap': () => {},
  'App.SetMath': () => {},
  'App.SetPreviewFont': () => {},
  'App.SetTitle': () => {},
  'App.ShowWindow': () => {
    state.showCalls++;
    state.showAt = performance.now();
    state.editorAtShow = Boolean(document.querySelector('.cm-editor'));
    state.themeAtShow = document.documentElement.dataset.appearance;
  },
}`);

const scenario = `<script>
(async () => {
  const state = window.__startup;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeout = 5000) => {
    const deadline = performance.now() + timeout;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error('timeout waiting for condition');
      await wait(25);
    }
  };
  const typeSpace = () => {
    const editor = document.querySelector('.cm-content');
    editor.focus();
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    if (!document.execCommand('insertText', false, ' ')) {
      editor.dispatchEvent(new InputEvent('beforeinput', {
        inputType: 'insertText', data: ' ', bubbles: true, cancelable: true,
      }));
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      let lastText = null;
      while (walker.nextNode()) lastText = walker.currentNode;
      if (!lastText) throw new Error('editor has no text node for fallback input');
      lastText.nodeValue += ' ';
      editor.dispatchEvent(new InputEvent('input', {
        inputType: 'insertText', data: ' ', bubbles: true,
      }));
    }
  };
  const results = [];
  let stage = 'initial';
  const report = (txt) => {
    const pre = document.createElement('pre');
    pre.id = 'startup-result';
    pre.textContent = 'STARTUP ' + txt;
    document.body.appendChild(pre);
  };
  try {
    let editorAt = 0;
    let previewAt = 0;
    await waitFor(() => {
      if (!editorAt && document.querySelector('.cm-content')) editorAt = performance.now();
      return state.showCalls === 1 && state.loadCalls === 1 && Boolean(document.querySelector('.cm-content'));
    });
    if (!editorAt) editorAt = performance.now();
    await wait(120);

    results.push({
      name: 'window-show-ready',
      ok: state.showCalls === 1 && state.showAt >= state.settingsDone &&
        state.editorAtShow && state.themeAtShow === 'dark',
    });
    results.push({
      name: 'startup-ipc-overlap',
      ok: state.settingsStart > 0 && state.startupStart > 0 &&
        Math.abs(state.startupStart - state.settingsStart) < 5 &&
        Math.max(state.settingsStart, state.startupStart) < Math.min(state.settingsDone, state.startupDone),
    });

    // Editor mode with collapsed TOC must skip hidden preview renders and KaTeX.
    stage = 'editor-hidden-no-render';
    typeSpace();
    await wait(160);
    const katexLoadedAtStart = performance.getEntriesByType('resource')
      .some((entry) => entry.name.includes('/chunks/katex-'));
    results.push({
      name: 'editor-hidden-no-render',
      ok: state.dirtyCalls.includes(true) &&
        state.renderInputs.length === 0 &&
        state.cssCalls === 0 &&
        !katexLoadedAtStart,
    });

    // First switch to Preview renders the buffered document once.
    stage = 'preview-first-render';
    document.querySelector('.seg button[data-mode="preview"]').click();
    await waitFor(() => {
      const ok = state.renderInputs.length === 1 &&
        Boolean(document.getElementById('preview')?.contentDocument?.getElementById('md-content'));
      if (ok && !previewAt) previewAt = performance.now();
      return ok;
    });
    results.push({
      name: 'preview-first-render',
      ok: state.renderInputs.length === 1 &&
        state.renderInputs[0].startsWith('# word') &&
        state.cssCalls === 1,
    });

    const frame = document.getElementById('preview');
    const frameDoc = frame.contentDocument;
    const style = frameDoc.head.querySelector('style');
    const article = frameDoc.getElementById('md-content');
    await wait(100);
    stage = 'copy-code-block';
    const copyButton = frameDoc.querySelector('.copy-code-btn');
    copyButton.click();
    await waitFor(() => copyButton.classList.contains('copied'));
    results.push({
      name: 'copy-code-block',
      ok: state.clip === 'copy me' && copyButton.getAttribute('aria-label') === '已复制' && copyButton.classList.contains('copied'),
    });

    let styleMutations = 0;
    let articleMutations = 0;
    new MutationObserver(() => { styleMutations++; }).observe(style, {
      childList: true, characterData: true, subtree: true,
    });
    new MutationObserver(() => { articleMutations++; }).observe(article, {
      childList: true, characterData: true, subtree: true,
    });

    stage = 'unchanged-preview-write';
    document.querySelector('.seg button[data-mode="split"]').click();
    await wait(60);
    typeSpace();
    await waitFor(() => state.renderInputs.length === 2);
    await wait(100);
    results.push({
      name: 'unchanged-preview-write',
      ok: state.renderInputs.length === 2 && styleMutations === 0 && articleMutations === 0,
    });

    state.clip = '';
    stage = 'copy-after-in-place-update';
    const updatedCopyButton = frameDoc.querySelector('.copy-code-btn');
    updatedCopyButton.click();
    await waitFor(() => updatedCopyButton.classList.contains('copied'));
    results.push({
      name: 'copy-after-in-place-update',
      ok: state.clip === 'copy me' && updatedCopyButton.getAttribute('aria-label') === '已复制' && updatedCopyButton.classList.contains('copied'),
    });

    const modeButtons = Array.from(document.querySelectorAll('.seg button'));
    results.push({
      name: 'mode-aria-contract',
      ok: modeButtons.length === 3 &&
        modeButtons.filter((btn) => btn.getAttribute('aria-selected') === 'true').length === 1 &&
        modeButtons[2].getAttribute('aria-selected') === 'true' &&
        ['editor', 'preview', 'split'].every((mode) =>
          document.querySelector('.seg button[data-mode="' + mode + '"]')),
    });
    results.push({
      name: 'dialog-submitters',
      ok: ['cancel', 'no', 'yes'].every((value) =>
        document.querySelector('#close-dialog button[value="' + value + '"]')) &&
        document.querySelector('#close-dialog form')?.getAttribute('method') === 'dialog',
    });

    stage = 'top-bar-drag-regions';
    const barBox = document.querySelector('.top-app-bar').getBoundingClientRect();
    const barY = barBox.top + barBox.height / 2;
    const boxOf = (selector) => document.querySelector(selector).getBoundingClientRect();
    const hitAt = (x, y) => document.elementFromPoint(x, y);
    const regionOf = (el) => getComputedStyle(el).getPropertyValue('--app-region').trim();
    const blankHits = [
      hitAt((boxOf('#title').right + boxOf('.seg').left) / 2, barY),
      hitAt((boxOf('.seg').right + boxOf('#btn-palette').left) / 2, barY),
      hitAt(boxOf('#title').left + boxOf('#title').width / 2, barY),
    ];
    const controlHits = ['#toc-collapse', '#tab-editor', '#btn-palette', '#btn-save', '#btn-more', '.win-close'].map((selector) => {
      const target = boxOf(selector);
      return hitAt(target.left + target.width / 2, barY);
    });
    results.push({
      name: 'top-bar-drag-regions',
      ok: blankHits[0] === document.querySelector('.app-bar-leading') &&
        blankHits[1] === document.querySelector('.app-bar-trailing') &&
        blankHits.every((hit) => hit && regionOf(hit) === 'drag' &&
          !hit.closest('button,input,textarea,select,a[href]')) &&
        controlHits.every((hit) => hit && regionOf(hit) === 'no-drag'),
    });

    const clickMenu = async (label) => {
      document.getElementById('btn-more').click();
      await waitFor(() => !document.getElementById('more-menu').hidden);
      [...document.querySelectorAll('#more-menu .dropdown-item')]
        .find((el) => el.textContent.includes(label))?.click();
    };
    const loadBeforeCancel = state.loadCalls;
    stage = 'open-cancel';
    await clickMenu('打开');
    await waitFor(() => document.getElementById('close-dialog')?.open);
    document.querySelector('#close-dialog button[value="cancel"]').click();
    await waitFor(() => !document.getElementById('close-dialog')?.open);
    results.push({ name: 'cancel-before-read', ok: state.loadCalls === loadBeforeCancel });
    await wait(100);

    state.rejectLoad = true;
    stage = 'drop-failure';
    window.__mygo.emit('mygo:file-drop', { paths: ['drop.md'], x: 0, y: 0 });
    await waitFor(() => document.getElementById('close-dialog')?.open);
    document.querySelector('#close-dialog button[value="no"]').click();
    await waitFor(() => !document.getElementById('close-dialog')?.open);
    await waitFor(() => document.getElementById('status-text')?.textContent === '打开失败');
    results.push({
      name: 'drop-read-failure-feedback',
      ok: state.loadPaths.at(-1) === 'drop.md' &&
        document.getElementById('status-text').textContent === '打开失败',
    });

    const editorView = () => {
      const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
      if (!view) throw new Error('cannot reach the CodeMirror view (cmTile internals changed)');
      return view;
    };
    stage = 'selection-visibility';
    document.querySelector('.seg button[data-mode="editor"]').click();
    const view = editorView();
    view.focus();
    view.dispatch({ selection: { anchor: 2, head: 6 } });
    view.coordsAtPos(2);
    await waitFor(() => document.querySelector('.cm-selectionBackground'));
    const selectionColor = () =>
      getComputedStyle(document.querySelector('.cm-selectionBackground')).backgroundColor;
    const alphaOf = (color) =>
      color.startsWith('rgba(') ? Number(color.slice(color.lastIndexOf(',') + 1, -1)) : 1;
    const selectionRect = document.querySelector('.cm-selectionBackground').getBoundingClientRect();
    const activeLine = document.querySelector('.cm-activeLine');
    const activeRect = activeLine.getBoundingClientRect();
    const darkSelectionOk =
      selectionRect.width > 0 && selectionRect.height > 0 &&
      activeRect.top < selectionRect.bottom && selectionRect.top < activeRect.bottom &&
      alphaOf(getComputedStyle(activeLine).backgroundColor) < 1 &&
      selectionColor() === 'rgba(230, 232, 236, 0.22)';
    await clickMenu('设置');
    await waitFor(() => document.getElementById('settings-dialog')?.open);
    document.getElementById('set-theme-light').click();
    await waitFor(() => document.documentElement.dataset.appearance === 'light');
    await waitFor(() => document.querySelector('.cm-selectionBackground'));
    results.push({
      name: 'selection-visibility',
      ok: darkSelectionOk && selectionColor() === 'rgb(222, 225, 231)',
    });
    document.getElementById('settings-dialog')?.close();

    const rendersBeforeNew = state.renderInputs.length;
    const cssBeforeNew = state.cssCalls;
    stage = 'empty-new-no-render';
    await clickMenu('新建');
    await waitFor(() => document.getElementById('close-dialog')?.open);
    document.querySelector('#close-dialog button[value="no"]').click();
    await waitFor(() => !document.getElementById('close-dialog')?.open);
    await wait(150);
    results.push({
      name: 'empty-new-no-render',
      ok: state.renderInputs.length === rendersBeforeNew &&
        state.cssCalls === cssBeforeNew &&
        document.getElementById('status-text')?.textContent === '就绪' &&
        document.getElementById('toc-tree')?.children.length === 0,
    });
    stage = 'preview-activation-render';
    document.querySelector('.seg button[data-mode="preview"]').click();
    await waitFor(() => state.renderInputs.length === rendersBeforeNew + 1);
    await wait(150);
    results.push({
      name: 'preview-activation-render',
      ok: state.renderInputs.length === rendersBeforeNew + 1 &&
        state.renderInputs.at(-1) === '' &&
        state.cssCalls === cssBeforeNew + 1,
    });

    stage = 'preview-mode-shortcuts';
    const saveDialogsBefore = state.saveDialogCalls;
    const previewOnly = document.querySelector('.pane')?.classList.contains('preview-only');
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 's', ctrlKey: true, bubbles: true, cancelable: true,
    }));
    await waitFor(() => state.saveDialogCalls === saveDialogsBefore + 1);
    results.push({
      name: 'preview-mode-shortcuts',
      ok: previewOnly && state.saveDialogCalls === saveDialogsBefore + 1 &&
        document.querySelector('.pane')?.classList.contains('preview-only'),
    });

    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime;
    const appResource = performance.getEntriesByType('resource').find((entry) => entry.name.endsWith('/app.js'));
    const fmt = (value) => Number.isFinite(value) ? value.toFixed(1) : 'n/a';
    const timings = 'timings fcp=' + fmt(fcp) +
      ' app=' + fmt(appResource?.startTime) + '-' + fmt(appResource?.responseEnd) +
      ' show=' + fmt(state.showAt) + ' editor=' + fmt(editorAt) + ' preview=' + fmt(previewAt);
    report(results.map((result) => result.name + ': ' + (result.ok ? 'PASS' : 'FAIL')).join(' | ') +
      (results.every((result) => result.ok) ? ' => ALL PASS' : ' => FAIL') + ' | ' + timings);
  } catch (err) {
    report('ERROR: ' + (err && err.message) +
      ' stage=' + stage +
      ' load=' + state.loadCalls +
      ' renders=' + state.renderInputs.length +
      ' dialog=' + Boolean(document.getElementById('close-dialog')?.open) +
      ' status=' + JSON.stringify(document.getElementById('status-text')?.textContent));
  }
})();
</script>`;

await runHeadlessCheck({
  inject: stubs + scenario,
  resultId: 'startup-result',
  budgetMs: 20000,
  windowSize: '1280,800',
});
