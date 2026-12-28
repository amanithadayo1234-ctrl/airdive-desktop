const borderHalo = document.getElementById('borderHalo');
const masksLayer = document.getElementById('masksLayer');
const arrowsSvg = document.getElementById('arrowsSvg');
const annotationsLayer = document.getElementById('annotationsLayer');

const COLORS = {
  sky: { stroke: '#0284c7', bg: 'rgba(240, 249, 255, 0.96)', border: 'rgba(2, 132, 199, 0.45)', ink: '#0c4a6e' },
  amber: { stroke: '#d97706', bg: 'rgba(255, 251, 235, 0.96)', border: 'rgba(217, 119, 6, 0.48)', ink: '#78350f' },
  emerald: { stroke: '#059669', bg: 'rgba(236, 253, 245, 0.96)', border: 'rgba(5, 150, 105, 0.42)', ink: '#064e3b' },
  rose: { stroke: '#e11d48', bg: 'rgba(255, 241, 242, 0.96)', border: 'rgba(225, 29, 72, 0.42)', ink: '#881337' },
  slate: { stroke: '#334155', bg: 'rgba(248, 250, 252, 0.96)', border: 'rgba(51, 65, 85, 0.4)', ink: '#0f172a' },
};

function renderAnnotations(items = []) {
  annotationsLayer.innerHTML = '';

  const defs = Object.entries(COLORS)
    .map(
      ([name, p]) =>
        `<marker id="m-${name}" markerWidth="10" markerHeight="10" refX="7" refY="5" orient="auto"><path d="M 0 1 L 8 5 L 0 9 z" fill="${p.stroke}"/></marker>`
    )
    .join('');

  const arrows = items
    .filter((i) => i.type === 'arrow')
    .map((a) => {
      const c = COLORS[a.color] || COLORS.sky;
      const mx = (a.x + a.toX) / 2;
      const my = Math.min(a.y, a.toY) - 42;
      return `<path class="arrow-path" d="M ${a.x} ${a.y} Q ${mx} ${my} ${a.toX} ${a.toY}" fill="none" stroke="${c.stroke}" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="8 6" marker-end="url(#m-${a.color || 'sky'})"/>`;
    })
    .join('');

  arrowsSvg.innerHTML = `<defs>${defs}</defs>${arrows}`;

  items.forEach((item) => {
    const pal = COLORS[item.color] || COLORS.sky;

    if (item.type === 'circle') {
      const wrap = document.createElement('div');
      wrap.className = 'circle-wrap';
      wrap.style.left = `${item.x / 10}%`;
      wrap.style.top = `${item.y / 10}%`;

      const size = Math.max(48, Math.min(140, (item.radius || 44) * 2));
      const ring = document.createElement('div');
      ring.className = 'circle-ring';
      ring.style.width = `${size}px`;
      ring.style.height = `${size}px`;
      ring.style.borderColor = pal.stroke;
      wrap.appendChild(ring);

      if (item.label) {
        const tag = document.createElement('div');
        tag.className = 'circle-label';
        tag.style.background = pal.bg;
        tag.style.borderColor = pal.border;
        tag.style.color = pal.ink;
        tag.textContent = item.label;
        wrap.appendChild(tag);
      }

      annotationsLayer.appendChild(wrap);
    }

    if (item.type === 'note') {
      const note = document.createElement('aside');
      note.className = 'sticky-note';
      note.style.left = `${Math.min(76, Math.max(4, item.x / 10))}%`;
      note.style.top = `${Math.min(76, Math.max(12, item.y / 10))}%`;
      note.style.background = pal.bg;
      note.style.borderColor = pal.border;
      note.style.color = pal.ink;

      const head = document.createElement('div');
      head.className = 'sticky-head';
      const title = document.createElement('span');
      title.textContent = 'AirDive Note';
      const closeBtn = document.createElement('button');
      closeBtn.className = 'sticky-close';
      closeBtn.type = 'button';
      closeBtn.textContent = '×';
      closeBtn.title = 'Dismiss note';

      closeBtn.addEventListener('mouseenter', () => window.airdive.setOverlayInteractive(true));
      closeBtn.addEventListener('mouseleave', () => window.airdive.setOverlayInteractive(false));
      closeBtn.addEventListener('click', () => {
        window.airdive.setOverlayInteractive(false);
        window.airdive.dismissAnnotation(item.id);
      });

      head.appendChild(title);
      head.appendChild(closeBtn);

      const body = document.createElement('p');
      body.textContent = item.text || '';

      note.appendChild(head);
      note.appendChild(body);
      annotationsLayer.appendChild(note);
    }
  });
}

function renderPrivacyMasks(masks = []) {
  masksLayer.innerHTML = '';
  masks
    .filter((m) => m && m.active)
    .forEach((m) => {
      const box = document.createElement('div');
      box.className = 'privacy-zone';
      box.style.left = `${m.x}%`;
      box.style.top = `${m.y}%`;
      box.style.width = `${m.width}%`;
      box.style.height = `${m.height}%`;
      box.textContent = `Redacted for AI: ${m.label || 'Private Zone'}`;
      masksLayer.appendChild(box);
    });
}

/**
 * Called from Electron main process before sending any desktop screenshot to an
 * AI provider. Paints solid opaque bars over active Privacy Masks locally.
 */
window.__redactFrame = function redactFrame(dataUrl, activeMasks) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      (activeMasks || []).forEach((m) => {
        const mx = (m.x / 100) * canvas.width;
        const my = (m.y / 100) * canvas.height;
        const mw = (m.width / 100) * canvas.width;
        const mh = (m.height / 100) * canvas.height;
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(mx, my, mw, mh);
        ctx.fillStyle = 'rgba(248,250,252,0.75)';
        ctx.font = '600 16px sans-serif';
        ctx.fillText(`REDACTED: ${m.label || 'Private'}`, mx + 10, my + 24);
      });
      resolve(canvas.toDataURL('image/jpeg', 0.74));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

window.airdive.onAnnotations(renderAnnotations);
window.airdive.onPrivacyMasks(renderPrivacyMasks);
window.airdive.onAgentBorder((active) => {
  borderHalo.classList.toggle('hidden', !active);
});
