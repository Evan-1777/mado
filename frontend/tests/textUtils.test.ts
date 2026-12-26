import assert from 'node:assert/strict';
import { countWords, matchScore } from '../src/textUtils.ts';

// countWords
assert.equal(countWords(''), 0);
assert.equal(countWords('   \n\t  '), 0);
assert.equal(countWords('hello world'), 2);
assert.equal(countWords('hello-world_2 test'), 2);
assert.equal(countWords('中文测试'), 4);
assert.equal(countWords('Mado 是一款轻量级 Markdown 编辑器'), 11);
assert.equal(countWords('a,b;c'), 3);
assert.equal(countWords('公式 $E=mc^2$'), 5);

// matchScore
assert.equal(matchScore('', { label: '保存' }), 1);
assert.equal(matchScore('保存', { label: '保存' }), 100);
assert.equal(matchScore('保存', { label: '保存文档' }), 80);
assert.ok(matchScore('文档', { label: '保存文档' }) > matchScore('save', { label: '保存文档', keywords: 'save' }));
assert.equal(matchScore('save', { label: '保存文档', keywords: 'save' }), 35);
assert.equal(matchScore('bwd', { label: 'bow down' }), 15);
assert.equal(matchScore('xyz', { label: '保存文档', keywords: 'save' }), 0);
assert.equal(matchScore('h2', { label: '安装说明', meta: 'H2 · L10' }), 35);

// Ranking sanity: exact > prefix > substring > keyword > subsequence
const exact = matchScore('导出', { label: '导出' });
const prefix = matchScore('导出', { label: '导出 HTML' });
const sub = matchScore('导出', { label: '快捷导出 HTML' });
const kw = matchScore('export', { label: '生成文件', keywords: 'export' });
const fuzzy = matchScore('exprt', { label: '生成文件', keywords: 'export' });
assert.ok(exact > prefix && prefix > sub && sub > kw && kw > fuzzy && fuzzy > 0);

console.log('textUtils self-check: OK');
