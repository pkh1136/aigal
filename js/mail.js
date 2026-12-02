// 메일 HTML을 화면에 넣기 전에 정리한다.
// - 스크립트·폼·외부 리소스를 부르는 태그와 on* 속성을 없앤다 (iframe sandbox와 CSP는 그대로 두고 한 겹 더).
// - 원격 이미지는 자리표시로 바꾸고, 사용자가 [보기]를 눌렀을 때만 불러온다.
// - 1×1 추적 픽셀과 CSS url(...) 원격 참조는 지운다.
const REMOTE = /^\s*(?:https?:)?\/\//i;
const SCRIPTY = /^\s*(?:javascript|vbscript|data:text\/html)/i;
const URL_ATTRS = new Set(['src', 'srcset', 'background', 'poster', 'lowsrc', 'dynsrc', 'data', 'href', 'xlink:href',
  'action', 'formaction', 'ping', 'longdesc', 'codebase', 'cite', 'manifest', 'imagesrcset']);
const DROP = 'script,iframe,frame,frameset,object,embed,applet,link,meta,base,form,input,button,textarea,select,'
  + 'audio,video,source,track,portal,noscript';

const FRAME_STYLE = 'body{margin:0;overflow-x:auto;overflow-wrap:anywhere}'
  + '.aigal-ph{display:inline-block;margin:4px 0;padding:8px 12px;border:1px dashed #9aa1c9;border-radius:6px;'
  + 'background:#f4f5fb;color:#3b4890;font:13px/1.4 system-ui,sans-serif;cursor:pointer}'
  + '.aigal-ph:focus-visible{outline:2px solid #e8a317;outline-offset:2px}.aigal-ph u{font-weight:bold}'
  + '.aigal-hidden{display:none!important}';

function stripCss(css) {
  let n = 0;
  const out = css
    .replace(/@import[^;]*;?/gi, () => { n++; return ''; })
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, quote, url) => {
      if (/^\s*data:image\//i.test(url)) return match;
      n++;
      return 'none';
    });
  return { css: out, n };
}

const tiny = (img) => {
  const w = parseInt(img.getAttribute('width') ?? '', 10);
  const h = parseInt(img.getAttribute('height') ?? '', 10);
  const style = img.getAttribute('style') ?? '';
  return (w <= 2 && h <= 2) || /(?:^|;)\s*(?:width|height)\s*:\s*[01]px/i.test(style);
};

export function sanitizeMail(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll(DROP).forEach((n) => n.remove());
  let blocked = 0;
  let trackers = 0;

  for (const node of doc.querySelectorAll('*')) {
    for (const { name, value } of [...node.attributes]) {
      const n = name.toLowerCase();
      if (n.startsWith('on')) {
        node.removeAttribute(name);
        continue;
      }
      if (n === 'style') {
        const r = stripCss(value);
        if (r.n) {
          node.setAttribute('style', r.css);
          blocked += r.n;
        }
        continue;
      }
      if (!URL_ATTRS.has(n)) continue;
      if (node.localName === 'a' && n === 'href') {
        if (SCRIPTY.test(value)) node.removeAttribute(name);
        continue;
      }
      if (node.localName === 'img' && n === 'src' && REMOTE.test(value)) {
        node.removeAttribute(name);
        if (tiny(node)) {
          trackers++;
          node.remove();
          break;
        }
        node.setAttribute('data-aigal-src', value.trim());
        continue;
      }
      if (n === 'srcset' || n === 'imagesrcset' || REMOTE.test(value) || SCRIPTY.test(value)) {
        node.removeAttribute(name);
        blocked++;
      }
    }
  }

  let images = 0;
  for (const img of doc.querySelectorAll('img[data-aigal-src]')) {
    const id = String(images++);
    img.setAttribute('data-ph', id);
    img.classList.add('aigal-hidden');
    const ph = doc.createElement('span');
    ph.className = 'aigal-ph';
    ph.setAttribute('data-ph', id);
    ph.setAttribute('role', 'button');
    ph.setAttribute('tabindex', '0');
    ph.append('🙈 이미지는 위험할 수 있어서 가려 뒀어요 ');
    const u = doc.createElement('u');
    u.textContent = '보기';
    ph.append(u);
    img.before(ph);
  }

  for (const style of doc.querySelectorAll('style')) {
    const r = stripCss(style.textContent);
    style.textContent = r.css;
    blocked += r.n;
  }
  for (const a of doc.querySelectorAll('a[href]')) a.setAttribute('rel', 'noopener noreferrer');

  const head = [...doc.head.querySelectorAll('style')].map((s) => s.outerHTML).join('');
  const page = '<!doctype html><html lang="ko"><head><meta charset="utf-8">'
    + '<meta name="referrer" content="no-referrer">'
    + `<style>${FRAME_STYLE}</style>${head}</head><body>${doc.body.innerHTML}</body></html>`;
  return { page, images, blocked, trackers };
}

// 사용자가 누른 자리표시의 이미지만 불러온다.
export function revealImage(doc, id) {
  const img = doc.querySelector(`img[data-ph="${CSS.escape(id)}"]`);
  const ph = doc.querySelector(`.aigal-ph[data-ph="${CSS.escape(id)}"]`);
  if (!img) return false;
  img.setAttribute('src', img.getAttribute('data-aigal-src'));
  img.removeAttribute('data-aigal-src');
  img.classList.remove('aigal-hidden');
  ph?.remove();
  return true;
}
