import { JSDOM } from 'jsdom';

const pages = [
  ['107', 'https://www.court.gov.cn/shenpan/xiangqing/143372.html'],
  ['17', 'https://www.court.gov.cn/shenpan/xiangqing/6003.html'],
  ['166', 'https://www.court.gov.cn/shenpan/xiangqing/331171.html'],
  ['typical-sale', 'https://www.court.gov.cn/zixun/xiangqing/16210.html'],
  ['typical-purchase', 'https://www.court.gov.cn/zixun/xiangqing/19202.html'],
];

function textOf(html) {
  const document = new JSDOM(html).window.document;
  const body = document.querySelector('.txt_txt') || document.body;
  const normalized = body.innerHTML.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n');
  const holder = document.createElement('div');
  holder.innerHTML = normalized;
  return (holder.textContent || '').split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}
for (const [id, url] of pages) {
  const response = await fetch(url);
  const html = await response.text();
  const text = textOf(html);
  console.log(JSON.stringify({ id, status: response.status, title: html.match(/<title>([\s\S]*?)<\/title>/i)?.[1], textLength: text.length }));
  if (id === 'typical-sale') {
    for (const needle of ['游某', '鸿达公司']) { const index = text.indexOf(needle); console.log(text.slice(Math.max(0, index - 300), index + 5000)); break; }
  } else if (id === 'typical-purchase') {
    const index = text.indexOf('邯郸市金城'); console.log(text.slice(Math.max(0, index - 300), index + 5000));
  } else console.log(text.slice(0, 6000));
  console.log('\n---END---\n');
}
