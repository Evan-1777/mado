// Dev-only headless-Chrome self-check for standalone HTML export and on-demand
// KaTeX chunk loading. Prerequisite: `npm run build` must have produced dist/.
import { runHeadlessCheck } from './headless.mjs';
import { runtimeStub } from './mygo-runtime.stub.mjs';

const startupDoc = '# 导出测试文档\n\n公式：$E = mc^2$\n\n```go\npackage main\n```\n';
const stateScript = `<script>
window.__exportTest = {
  themeCssCalls: [],
  dialogCalls: 0,
  dialogName: '',
  cancelDialog: false,
  failDialog: false,
  chosenPath: '/tmp/export_result.html',
  savedPath: '',
  savedHtml: '',
};
const state = window.__exportTest;
</script>`;
const stubs = stateScript + runtimeStub(`{
  'App.ForceQuit': () => {},
  'App.GetCSS': () => '/* mado theme tokens: dark */\\nbody { color: #fff; }',
  'App.GetThemeCSS': (theme) => {
    state.themeCssCalls.push(theme);
    return '/* mado theme tokens: ' + theme + ' */\\nbody { color: #242424; }';
  },
  'App.GetSettings': () => ({ theme:'dark', wrap:true, math:true, previewFont:'Cascadia Code', windowWidth:1280, windowHeight:800, windowMaximized:false }),
  'App.GetStartupFile': () => 'test.md',
  'App.LoadFile': () => ${JSON.stringify(startupDoc)},
  'App.SaveFile': () => {},
  'App.SaveFileDialog': () => '',
  'App.OpenFileDialog': () => '',
  'App.SaveHtmlFileDialog': (name) => {
    state.dialogCalls++;
    state.dialogName = name;
    if (state.failDialog) return Promise.reject(new Error('native dialog crashed'));
    if (state.cancelDialog) return Promise.resolve('');
    return Promise.resolve(state.chosenPath);
  },
  'App.SaveHtmlFile': (path, html) => {
    state.savedPath = path;
    state.savedHtml = html;
  },
  'App.Render': () =>
    '<h1 id="导出测试">导出测试</h1><p>公式：<span class="math-inline" data-tex="E = mc^2">E = mc^2</span></p><div class="md-line" data-line="5"><pre class="chroma"><code>package main</code></pre></div>',
  'App.SetClipboard': () => {},
  'App.SetWindowState': () => {},
  'App.SetDirty': () => {},
  'App.SetTheme': () => {},
  'App.SetWrap': () => {},
  'App.SetMath': () => {},
  'App.SetPreviewFont': () => {},
  'App.SetTitle': () => {},
  'App.ShowWindow': () => {},
}`);

const scenario = `<script>
(async () => {
  const state = window.__exportTest;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate, timeout = 10000) => {
    const deadline = performance.now() + timeout;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error('timeout waiting for condition');
      await wait(30);
    }
  };
  const results = [];
  const report = (txt) => {
    const pre = document.createElement('pre');
    pre.id = 'export-result';
    pre.textContent = 'EXPORT ' + txt;
    document.body.appendChild(pre);
  };

  try {
    await waitFor(() => document.querySelector('.cm-content'));
    await wait(100);

    const katexBeforeExport = performance.getEntriesByType('resource')
      .some((entry) => entry.name.includes('/chunks/katex-'));

    const exportDialog = document.getElementById('export-dialog');
    const statusEl = document.getElementById('status-text');
    const statusContainer = statusEl.parentElement;

    document.getElementById('btn-more').click();
    await waitFor(() => !document.getElementById('more-menu').hidden);
    [...document.querySelectorAll('#more-menu .dropdown-item')]
      .find((el) => el.textContent.includes('导出 HTML'))?.click();
    await waitFor(() => exportDialog.open);

    const themeLightBtn = exportDialog.querySelector('[data-theme="light"]');
    const themeCurrentBtn = exportDialog.querySelector('[data-theme="current"]');
    const controlsOk = Boolean(themeLightBtn && themeCurrentBtn &&
      themeLightBtn.getAttribute('aria-pressed') === 'true' &&
      themeCurrentBtn.getAttribute('aria-pressed') === 'false');
    results.push({ name: 'modal-open-and-controls', ok: controlsOk });

    const getBodySnapshot = () => {
      const cs = window.getComputedStyle(document.body);
      return {
        maxWidth: cs.maxWidth,
        paddingTop: cs.paddingTop,
        fontSize: cs.fontSize,
        backgroundColor: cs.backgroundColor,
      };
    };
    const bodyBefore = getBodySnapshot();
    let shellPollutionDetected = false;
    let pollCount = 0;
    const pollTimer = setInterval(() => {
      pollCount++;
      const cur = getBodySnapshot();
      if (
        cur.maxWidth !== bodyBefore.maxWidth ||
        cur.paddingTop !== bodyBefore.paddingTop ||
        cur.fontSize !== bodyBefore.fontSize ||
        cur.backgroundColor !== bodyBefore.backgroundColor
      ) {
        shellPollutionDetected = true;
      }
    }, 20);

    const submitBtn = exportDialog.querySelector('button[value="export"]');
    submitBtn.click();

    await waitFor(() => Boolean(state.savedHtml), 10000);
    await waitFor(() => !exportDialog.open, 5000);
    clearInterval(pollTimer);

    const katexAfterExport = performance.getEntriesByType('resource')
      .some((entry) => entry.name.includes('/chunks/katex-'));
    results.push({
      name: 'lazy-katex-chunk-on-export',
      ok: !katexBeforeExport && katexAfterExport,
    });

    const bodyAfter = getBodySnapshot();
    const shellUnpolluted =
      !shellPollutionDetected &&
      pollCount > 0 &&
      bodyAfter.maxWidth === bodyBefore.maxWidth &&
      bodyAfter.paddingTop === bodyBefore.paddingTop &&
      bodyAfter.fontSize === bodyBefore.fontSize &&
      bodyAfter.backgroundColor === bodyBefore.backgroundColor;
    results.push({ name: 'shell-layout-unpolluted', ok: shellUnpolluted });

    const out = state.savedHtml;
    const htmlValid =
      out.startsWith('<!DOCTYPE html>') &&
      out.includes('<html lang="zh-CN">') &&
      out.includes('<meta http-equiv="Content-Security-Policy"') &&
      out.includes("default-src 'none'") &&
      out.includes('<title>test</title>') &&
      out.includes('/* mado theme tokens: light */') &&
      out.includes('cdn.jsdelivr.net/npm/katex@') && out.includes('/dist/katex.min.css') &&
      out.includes('@page { size: A4; margin: 20mm; }') &&
      out.includes('print-color-adjust: exact') &&
      out.includes('-webkit-print-color-adjust: exact') &&
      out.includes('pre { overflow-x: visible !important; white-space: pre-wrap !important; word-break: break-word !important; }') &&
      out.includes('.md-line, pre, blockquote, table, img, figure { break-inside: avoid; page-break-inside: avoid; }') &&
      out.includes('.copy-code-btn { display: none !important; }') &&
      out.includes('class="katex"') &&
      out.includes('katex-html') &&
      out.includes('aria-hidden="true"') &&
      out.includes('katex-mathml') &&
      out.includes('<math') &&
      out.includes('</math>') &&
      state.savedPath === '/tmp/export_result.html' &&
      state.dialogName === 'test.html' &&
      state.themeCssCalls.includes('light') &&
      statusEl.textContent.includes('已导出: export_result.html');
    results.push({ name: 'export-success-html', ok: htmlValid });

    state.savedHtml = '';
    state.savedPath = '';
    state.cancelDialog = true;
    document.getElementById('btn-more').click();
    await waitFor(() => !document.getElementById('more-menu').hidden);
    [...document.querySelectorAll('#more-menu .dropdown-item')]
      .find((el) => el.textContent.includes('导出 HTML'))?.click();
    await waitFor(() => exportDialog.open);
    submitBtn.click();
    await waitFor(() => !submitBtn.disabled, 5000);
    results.push({
      name: 'export-cancel-silence',
      ok: state.savedHtml === '' && !statusContainer.classList.contains('error'),
    });
    exportDialog.close();

    state.cancelDialog = false;
    state.failDialog = true;
    document.getElementById('btn-more').click();
    await waitFor(() => !document.getElementById('more-menu').hidden);
    [...document.querySelectorAll('#more-menu .dropdown-item')]
      .find((el) => el.textContent.includes('导出 HTML'))?.click();
    await waitFor(() => exportDialog.open);
    submitBtn.click();
    await waitFor(() => !submitBtn.disabled, 5000);
    results.push({
      name: 'export-error-feedback',
      ok: statusEl.textContent === '导出失败' && statusContainer.classList.contains('error'),
    });

    const reentryErrors = [];
    const onWindowError = (event) => { reentryErrors.push(event.message || String(event.error)); };
    window.addEventListener('error', onWindowError);
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'p', ctrlKey: true, bubbles: true, cancelable: true,
    }));
    await wait(80);
    window.removeEventListener('error', onWindowError);
    results.push({
      name: 'modal-reentry-guard',
      ok: reentryErrors.length === 0 && exportDialog.open === true,
    });

    report(results.map((r) => r.name + ': ' + (r.ok ? 'PASS' : 'FAIL')).join(' | ') +
      (results.every((r) => r.ok) ? ' => ALL PASS' : ' => FAIL'));
  } catch (err) {
    report('ERROR: ' + (err && err.message) +
      ' editor=' + Boolean(document.querySelector('.cm-content')) +
      ' dialogOpen=' + Boolean(document.getElementById('export-dialog')?.open) +
      ' savedPath=' + JSON.stringify(state.savedPath) +
      ' status=' + JSON.stringify(document.getElementById('status-text')?.textContent));
  }
})();
</script>`;

await runHeadlessCheck({
  inject: stubs + scenario,
  resultId: 'export-result',
  budgetMs: 25000,
});
