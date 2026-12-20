// Dev-only headless-Chrome self-check for preview scroll position across
// mode switches. Prerequisite: `npm run build` must have produced dist/.
import { runHeadlessCheck } from './headless.mjs';
import { runtimeStub } from './mygo-runtime.stub.mjs';

const longMd = Array.from({ length: 800 }, (_, i) => '## 标题 ' + i + '\n\n段落内容 ' + i + '\n').join('');
const stateScript = `<script>
window.__modeScroll = {};
</script>`;
const stubs = stateScript + runtimeStub(`{
  'App.ForceQuit': () => {},
  'App.GetCSS': () => '',
  'App.GetSettings': () => ({ theme:'dark', wrap:true, math:true, previewFont:'Cascadia Code', windowWidth:1280, windowHeight:800, windowMaximized:false }),
  'App.GetStartupFile': () => 'test.md',
  'App.LoadFile': () => ${JSON.stringify(longMd)},
  'App.SaveFile': () => {},
  'App.SaveFileDialog': () => '',
  'App.OpenFileDialog': () => '',
  'App.Render': () => Array.from({length: 300}, (_, i) =>
    '<div data-line="' + (i % 50 + 1) + '" style="height:40px">block ' + i + '</div>').join(''),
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
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  const pre = document.createElement('pre');
  pre.id = 'modescroll-result';
  const report = (txt) => { pre.textContent = 'MODESCROLL ' + txt; document.body.appendChild(pre); };
  try {
    for (let i = 0; i < 400; i++) {
      if (document.querySelector('.cm-content') && document.querySelector('[data-mode="preview"]')) break;
      await wait(25);
    }
    // Editor mode defers preview rendering; switch to preview first.
    document.querySelector('[data-mode="preview"]').click();
    let frame;
    for (let i = 0; i < 400; i++) {
      frame = document.getElementById('preview');
      const fr = frame && frame.contentDocument;
      if (fr && fr.getElementById('md-content') && fr.querySelector('[data-line]')) break;
      await wait(25);
    }
    if (!frame?.contentDocument?.scrollingElement) throw new Error('preview iframe never became ready');
    const se = frame.contentDocument.scrollingElement;

    async function cycle(name, fromMode, awayMode, backMode) {
      document.querySelector('[data-mode="' + fromMode + '"]').click();
      await wait(60);
      se.scrollTop = 4000;
      const before = se.scrollTop;
      document.querySelector('[data-mode="' + awayMode + '"]').click();
      await wait(80);
      const paneCls = document.querySelector('main.pane').className;
      const hidden = getComputedStyle(document.querySelector('.preview-col')).display === 'none';
      const whileHidden = se.scrollTop;
      document.querySelector('[data-mode="' + backMode + '"]').click();
      await wait(80);
      const after = se.scrollTop;
      const expectHidden = awayMode !== 'split';
      const switched = awayMode === 'split'
        ? !paneCls.includes('-only')
        : paneCls.includes(awayMode + '-only') && hidden === expectHidden;
      results.push({ name, before, whileHidden, after, ok: switched && before > 0 && after === before });
    }

    await cycle('preview-editor-preview', 'preview', 'editor', 'preview');
    await cycle('split-editor-split', 'split', 'editor', 'split');
    await cycle('preview-split-preview', 'preview', 'split', 'preview');

    {
      const scroller = document.querySelector('.cm-editor .cm-scroller');
      document.querySelector('[data-mode="editor"]').click();
      await wait(60);
      const view = document.querySelector('.cm-content')?.cmTile?.root?.view;
      if (!view) throw new Error('cannot reach the CodeMirror view');
      view.dispatch({ selection: { anchor: view.state.doc.line(400).from }, scrollIntoView: true });
      if (typeof view.measure === 'function') view.measure();
      for (let i = 0; i < 40 && scroller.scrollTop === 0; i++) await wait(25);
      const before = scroller.scrollTop;
      document.querySelector('[data-mode="preview"]').click();
      await wait(80);
      const paneCls = document.querySelector('main.pane').className;
      const editorHidden = getComputedStyle(document.querySelector('.editor-col')).display === 'none';
      document.querySelector('[data-mode="editor"]').click();
      await wait(80);
      const after = scroller.scrollTop;
      const switched = paneCls.includes('preview-only') && editorHidden;
      results.push({ name: 'editor-preview-editor', before, whileHidden: -1, after, ok: switched && before > 0 && after === before });
    }

    report(results.map((r) =>
      r.name + ': before=' + r.before + ' whileHidden=' + r.whileHidden + ' after=' + r.after + (r.ok ? ' PASS' : ' FAIL')
    ).join(' | ') + (results.every((r) => r.ok) ? ' => ALL PASS' : ' => FAIL'));
  } catch (err) {
    report('ERROR: ' + (err && err.message));
  }
})();
</script>`;

await runHeadlessCheck({
  inject: stubs + scenario,
  resultId: 'modescroll-result',
  budgetMs: 20000,
});
