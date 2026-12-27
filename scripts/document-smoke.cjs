const assert = require('node:assert/strict');
const {zipSync,strToU8} = require('fflate');

// Reproducible, non-private test files. The last PDF page contains graphics only.
function pdfFixture() {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  for (const [n,title,line] of [[1,'Documentation','The library opens at nine every morning.'],
    [2,'Translation','We took a walk along the river after lunch.'],[3,'','']]) {
    const commands = '0.04 0.44 0.31 rg 42 516 42 5 re f 0.10 0.20 0.17 rg\n' +
      (title ? 'BT /F1 28 Tf 42 463 Td (' + title + ') Tj ET\n' +
        'BT /F1 15 Tf 42 414 Td (' + line + ') Tj ET\n' +
        'BT /F1 15 Tf 42 376 Td (A quiet reading room is on the first floor.) Tj ET\n' :
        '0.9 0.96 0.93 rg 42 160 344 290 re f\n');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 440 580] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
      (3 + n*2) + ' 0 R >>','<< /Length ' + commands.length + ' >>\nstream\n' + commands + 'endstream');
  }
  let content = '%PDF-1.4\n';
  let offsets = '0000000000 65535 f \n';
  objects.forEach((obj,i) => {
    offsets += String(content.length).padStart(10,'0') + ' 00000 n \n';
    content += (i+1) + ' 0 obj\n' + obj + '\nendobj\n';
  });
  const count = objects.length + 1;
  return Buffer.from(content + 'xref\n0 ' + count + '\n' + offsets +
    'trailer\n<< /Root 1 0 R /Size ' + count + ' >>\nstartxref\n' + content.length + '\n%%EOF\n');
}

const officeFixture = files => Buffer.from(zipSync(Object.fromEntries(
  Object.entries(files).map(([name,content]) => [name,strToU8(content)]))));

async function documents({ctx,ext,network,shot,scans}) {
  const native = await ctx.newPage();
  const beforeNative = network.length;
  await native.goto('https://selection.test/sample.pdf#page=2',{waitUntil:'commit'});
  const launch = native.getByRole('button',{name:'对照翻译'});
  await launch.waitFor();
  const opened = ctx.waitForEvent('page');
  await launch.click();
  const direct = await opened;
  await direct.locator('#progress').filter({hasText:'划词'}).waitFor();
  assert.equal(await direct.locator('#number').inputValue(),'2');
  assert.equal(await direct.locator('.sheet').count(),3);
  assert.ok(!direct.url().includes('sample.pdf'));
  assert.equal(await native.locator('#st-open-document').count(),1);
  assert.equal(network.length,beforeNative);
  await direct.close();
  await native.bringToFront();
  await shot(native,'pdf-host');
  await native.locator('[aria-label="隐藏文档入口"]').click();
  assert.equal(await native.locator('#st-open-document').count(),0);
  await native.close();
  console.log('PASS PDF host shortcut, separate reader tab and page fragment');

  const reader = await ctx.newPage();
  const load = async (name,buffer,mimeType='application/octet-stream') => {
    await reader.locator('#file').setInputFiles({name,buffer,mimeType});
    await reader.locator('#document:not([hidden]),#message.error').first().waitFor();
    if (await reader.locator('#message.error').isVisible()) throw Error(await reader.locator('#message').innerText());
    await reader.locator('#progress').filter({hasText:'划词'}).waitFor();
  };
  await reader.goto(ext + '/reader.html');
  await reader.locator('#engine option').first().waitFor({state:'attached'});
  const before = network.length;
  await shot(reader,'import');
  await load('Reading.pdf',pdfFixture(),'application/pdf');
  assert.equal(await reader.locator('.sheet').count(),3);
  const first = reader.locator('.sheet').first();
  await first.locator('canvas[data-ready]').waitFor();
  const word = first.locator('.textLayer span').filter({hasText:'Documentation'});
  await word.waitFor();
  assert.equal(await first.locator('p').count(),3);
  assert.equal(network.length,before,'opening a PDF must not send text');
  await shot(reader,'pdf');
  await word.dblclick({position:{x:35,y:12}});
  await reader.locator('#st-translate-icon').click();
  await reader.locator('.st-translated-content').first().waitFor();
  await reader.locator('.st-btn-swap').click();
  await reader.locator('.st-translated-content').first().waitFor();
  await reader.keyboard.press('Escape');
  await reader.locator('#start').click();
  await first.locator('.st-inline-output').first().waitFor();
  await reader.locator('#next').click();
  const second = reader.locator('.sheet').nth(1);
  const top = async () => (await second.boundingBox()).y;
  const y = await top();
  await second.locator('p .st-inline-output').nth(2).waitFor();
  assert.match(await second.innerText(),/午饭后/);
  assert.ok(Math.abs(y - await top()) <= 1);
  assert.equal(await reader.locator('#number').inputValue(),'2');
  await shot(reader,'pdf-dual');
  await reader.locator('#start').click();
  await reader.locator('#next').click();
  const scan = reader.locator('.scan button');
  await reader.locator('.sheet').last().locator('canvas[data-ready]').waitFor();
  const ocrStart = network.length;
  await scan.click();
  await reader.getByRole('button',{name:'取消'}).click();
  assert.equal(network.length,ocrStart);
  assert.deepEqual(scans,[]);
  await scan.click();
  await reader.getByRole('button',{name:'发送并识别'}).click();
  await reader.getByText('Recognized text',{exact:true}).waitFor();
  assert.deepEqual(scans,[true]);
  await reader.locator('#prev').click();
  assert.equal(await reader.locator('#number').inputValue(),'2');
  await reader.locator('#engine').selectOption('local');
  await load('Library.docx',officeFixture({'word/document.xml':
    '<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>docu</w:t></w:r><w:r><w:t>mentation</w:t></w:r></w:p></w:body></w:document>'}));
  await reader.locator('#start').click();
  await reader.locator('.st-inline-output').filter({hasText:'en-zh-documentation'}).waitFor();
  await load('Presentation.pptx',officeFixture({
    'ppt/slides/slide10.xml':'<p><t>Second</t></p>', 'ppt/slides/slide2.xml':'<p><t>First</t></p>'}));
  assert.deepEqual(await reader.locator('#document p').allInnerTexts(),['First','Second']);
  await load('Workbook.xlsx',officeFixture({
    'xl/sharedStrings.xml':'<sst><si><t>Heading</t></si></sst>',
    'xl/worksheets/sheet1.xml':'<rows><row><c t="s"><v>0</v></c><c t="inlineStr"><is><t>Details</t></is></c></row></rows>'}));
  assert.match(await reader.locator('#document p').innerText(),/Heading.*Details/);
  await load('OpenText.odt',officeFixture({'content.xml':'<doc><h>Title</h><p>Text</p></doc>'}));
  assert.deepEqual(await reader.locator('#document p').allInnerTexts(),['Title','Text']);
  await load('Page.html',Buffer.from('<h1>Hello</h1><script>alert(1)</script><img src="https://external.invalid/photo"><p>World</p>'));
  assert.deepEqual(await reader.locator('#document p').allInnerTexts(),['Hello','World']);
  await load('Text.md',Buffer.from('# Chapter\nHello world.\nAnother paragraph.'));
  await reader.locator('#start').click();
  await reader.locator('p .st-inline-output').nth(2).waitFor();
  assert.equal(network.length,ocrStart);
  await reader.close();
  console.log('PASS PDF text layer, swap, bilingual navigation, OCR consent, Word, slides, sheets, ODT, inert HTML and Markdown');
}
module.exports = {documents,pdfFixture,officeFixture};
