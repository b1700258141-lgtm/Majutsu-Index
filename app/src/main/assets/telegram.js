(function install() {
  if (!document.head || !document.body) {
    document.addEventListener('DOMContentLoaded', install, {once:true});
    return;
  }
  if (window.inkChatAppearance) {
    window.inkChatAppearance.refresh(window.inkChatCss);
    delete window.inkChatCss;
    return;
  }

  const key = 'inkchat-reading-v2';
  const has = (object, name) => Object.prototype.hasOwnProperty.call(object, name);
  const colors = { mint: '#a0e5d7', blue: '#acd5ff', gold: '#f2d39c', rose: '#ffbcd7' };
  const themes = {
    mint: ['薄荷', '#a0e5d7'], azure: ['海盐蓝', '#8fc9ff'],
    lilac: ['雾紫', '#d8baff'], amber: ['暖琥珀', '#f2c582'],
    rose: ['珊瑚粉', '#ffafc4'], jade: ['松石绿', '#a9dfab'],
    charcoal: ['曜黑', '#777777'], custom: ['自定义', '']
  };
  const validColor = value => /^#[0-9a-f]{6}$/i.test(value || '');
  const scenes = { site: '原站', slate: '石墨', fjord: '深湾', plum: '暮紫', photo: '图片' };
  const assistant = '.author-region-character-message';
  const forumImage = ':root[data-ink-post-route] .bg-black > .swiper.h-full .swiper-zoom-container > img[src]';
  const sharedImage = '[data-image-viewer] .image-viewer-swiper .swiper-zoom-container > .swiper-zoom-target > img[src]';
  const openDialogs = ':is(dialog[open], :is([role="dialog"],[role="alertdialog"],[data-slot="drawer-content"])' +
    ':is([data-open],[data-state="open"],[aria-modal="true"]))' +
    ':not([hidden],[data-closed],[data-ending-style],[data-state="closed"],dialog:not([open]))';
  const floatingLayer = '[data-side][data-align]';
  const scrollRegion = '[class~="overflow-y-auto"][class~="overscroll-contain"]';
  const highlight = 'ink-dialogue';
  const hasHighlight = typeof Highlight !== 'undefined' && !!window.CSS?.highlights;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* default settings */ }
  const prefs = {
    theme: has(themes, saved?.theme) ? saved.theme : 'mint',
    custom: validColor(saved?.custom) ? saved.custom : '#9eb1ff',
    scene: has(scenes, saved?.scene) ? saved.scene : 'fjord',
    size: Number.isInteger(saved?.size) ? Math.max(14, Math.min(24, saved.size)) : 16,
    color: has(colors, saved?.color) || saved?.color === 'off' ? saved.color : 'mint',
    photo: typeof saved?.photo === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(saved.photo) ? saved.photo : ''
  };

  const sheet = document.createElement('style');
  function ensureStyles(css) {
    if (typeof css === 'string' && css !== sheet.textContent) sheet.textContent = css;
    if (!sheet.isConnected && document.head) document.head.append(sheet);
  }
  ensureStyles(window.inkChatCss);
  new MutationObserver(() => ensureStyles()).observe(document.head, {childList:true});
  delete window.inkChatCss;
  let reading, composer, trigger, panel, modelBar, nativeHeader, avatar, shortcuts, shortcutPopup, shortcutPositioner, section = 'actions';
  let frame = 0, viewportFrame = 0, dialogueFrame = 0, opened = false, readingTouch;
  let draft, categoryPanel, categoryToggle;
  let activeDialogs = new Set();
  let rangeCache = new WeakMap();

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, fn, className, label) {
    const node = element('button', className, text);
    node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    node.addEventListener('click', fn);
    return node;
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
      return true;
    } catch { return false; }
  }

  function styleReading() {
    if (!reading) return;
    reading.dataset.inkScene = prefs.scene;
    reading.style.setProperty('--ink-size', prefs.size + 'px');
    reading.style.setProperty('--ink-dialogue', colors[prefs.color] || 'inherit');
    if (prefs.photo && prefs.scene === 'photo') reading.style.setProperty('--ink-photo', 'url("' + prefs.photo + '")');
    else reading.style.removeProperty('--ink-photo');
  }

  function dialogueRanges(block) {
    const cached = rangeCache.get(block);
    if (cached) return cached;
    const ranges = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode: node => node.parentElement.closest(
        'pre,code,button,a,script,style,[data-message-actions],.author-region-speaker-name,[aria-hidden="true"]'
      ) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    const groups = new Map();
    while (walker.nextNode()) {
      const text = walker.currentNode;
      const paragraph = text.parentElement.closest('p,li,blockquote,div');
      const group = groups.get(paragraph) || { value: '', nodes: [] };
      group.nodes.push({ text, start: group.value.length });
      group.value += text.data;
      groups.set(paragraph, group);
    }
    for (const {value, nodes} of groups.values()) {
      const quotes = /“[^”\n]+”|「[^」\n]+」|『[^』\n]+』|(?<![\w])"[^"\n]+"(?![\w])/g;
      for (const match of value.matchAll(quotes)) {
        const from = match.index;
        const to = from + match[0].length;
        // Paint the quoted text without replacing React nodes or changing copied text.
        for (const {text, start} of nodes) {
          const lo = Math.max(0, from - start);
          const hi = Math.min(text.length, to - start);
          if (hi <= lo) continue;
          const range = document.createRange();
          range.setStart(text, lo);
          range.setEnd(text, hi);
          ranges.push(range);
        }
      }
    }
    rangeCache.set(block, ranges);
    return ranges;
  }

  function paintDialogue() {
    if (!hasHighlight) return;
    if (!reading || prefs.color === 'off') {
      CSS.highlights.delete(highlight);
      return;
    }
    const ranges = new Highlight();
    reading.querySelectorAll(assistant).forEach(block => {
      for (const range of dialogueRanges(block)) ranges.add(range);
    });
    CSS.highlights.set(highlight, ranges);
  }

  function scheduleDialogue() {
    if (!hasHighlight || dialogueFrame) return;
    dialogueFrame = requestAnimationFrame(() => {
      dialogueFrame = 0;
      paintDialogue();
    });
  }

  const readingObserver = new MutationObserver(records => {
    for (const {target} of records) {
      const block = (target.nodeType === Node.TEXT_NODE ? target.parentElement : target)?.closest(assistant);
      if (block) rangeCache.delete(block);
    }
    scheduleDialogue();
  });

  function note(message) {
    const line = panel.querySelector('[role=status]');
    if (line) line.textContent = message;
  }

  function update() {
    styleReading();
    styleTheme();
    paintDialogue();
    const persisted = save();
    render();
    if (!persisted) note('设备存储空间不足，此设置仅在当前页面有效。');
  }

  async function loadPhoto(file) {
    if (!file || !file.type.startsWith('image/')) return;
    if (file.size > 20 * 1024 * 1024) { note('请选择小于 20 MB 的图片。'); return; }
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const ratio = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#141820';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      prefs.photo = canvas.toDataURL('image/jpeg', .8);
      prefs.scene = 'photo';
      if (panel) update(); else save();
    } catch {
      if (panel) note('无法读取这张图片，请试试 JPG 或 PNG。');
    } finally { bitmap?.close(); }
  }

  function choosePhoto() {
    const input = element('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.hidden = true;
    input.addEventListener('change', () => loadPhoto(input.files[0]), {once: true});
    // The picker receives a local file. Only this script reads it.
    panel.append(input);
    input.click();
    input.addEventListener('change', () => input.remove(), {once: true});
    input.addEventListener('cancel', () => input.remove(), {once: true});
  }

  function styleTheme() {
    const accent = prefs.theme === 'custom' ? prefs.custom : themes[prefs.theme][1];
    const [r,g,b] = accent.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    const light = .2126 * r + .7152 * g + .0722 * b;
    const style = document.documentElement.style;
    document.documentElement.toggleAttribute('data-ink-charcoal', prefs.theme === 'charcoal');
    style.setProperty('--ink-ui-accent', accent);
    style.setProperty('--ink-ui-on-accent', light > .18 ? '#101820' : '#ffffff');
  }

  function renderThemes() {
    const row = element('div', 'ink-theme-row');
    row.append(element('div', 'ink-label', 'UI 主题颜色'));
    const swatches = element('div', 'ink-colors ink-theme-swatches');
    for (const [id, [name, color]] of Object.entries(themes)) {
      if (id === 'custom') continue;
      const choice = button('●', () => { prefs.theme = id; update(); }, '', name);
      choice.title = name;
      choice.style.color = color;
      choice.setAttribute('aria-pressed', String(prefs.theme === id));
      swatches.append(choice);
    }
    const picker = element('input');
    picker.type = 'color';
    picker.value = prefs.custom;
    picker.setAttribute('aria-label', '自定义 UI 主题颜色');
    picker.title = '自定义 UI 主题颜色';
    picker.addEventListener('input', () => {
      prefs.custom = picker.value;
      prefs.theme = 'custom';
      styleTheme();
      save();
      swatches.querySelectorAll('button').forEach(node => node.setAttribute('aria-pressed', 'false'));
    });
    swatches.append(picker);
    row.append(swatches);
    return row;
  }

  function renderAppearance() {
    const body = element('div');
    body.append(element('div', 'ink-label', '聊天背景'));
    const backgrounds = element('div', 'ink-scenes');
    for (const [id, name] of Object.entries(scenes)) {
      const tile = button(name, () => {
        if (id === 'photo' && (!prefs.photo || prefs.scene === 'photo')) choosePhoto();
        else { prefs.scene = id; update(); }
      }, '', id === 'photo' ? '选择或更换本机背景图片' : name);
      tile.dataset.value = id;
      tile.setAttribute('aria-pressed', String(prefs.scene === id));
      backgrounds.append(tile);
    }
    body.append(backgrounds, renderThemes());
    const size = element('div', 'ink-panel-row');
    const controls = element('div', 'ink-stepper');
    const smaller = button('−', () => { prefs.size--; update(); }, '', '缩小字号');
    const larger = button('+', () => { prefs.size++; update(); }, '', '增大字号');
    smaller.disabled = prefs.size <= 14;
    larger.disabled = prefs.size >= 24;
    const readingSize = element('output', '', String(prefs.size));
    readingSize.setAttribute('aria-live', 'polite');
    controls.append(smaller, readingSize, larger);
    size.append(element('span', 'ink-label', '正文字号'), controls);
    body.append(size);
    const quotes = element('div', 'ink-panel-row');
    const swatches = element('div', 'ink-colors');
    for (const [id, name] of Object.entries({ off: '关闭', mint: '薄荷', blue: '冰蓝', gold: '琥珀', rose: '蔷薇' })) {
      const choice = button(id === 'off' ? '×' : '●', () => { prefs.color = id; update(); }, '', name);
      choice.disabled = !hasHighlight;
      if (colors[id]) choice.style.color = colors[id];
      choice.setAttribute('aria-pressed', String(prefs.color === id));
      swatches.append(choice);
    }
    quotes.append(element('span', 'ink-label', '对白高亮'), swatches);
    body.append(quotes);
    const status = element('p', 'ink-panel-status', hasHighlight ? '识别引号内的对白' : '当前 WebView 不支持对白高亮');
    status.setAttribute('role', 'status');
    body.append(status);
    return body;
  }

  function originalControls() {
    if (!draft) return {};
    const scope = draft.closest('.app-chat-shell') || document;
    const modelRoot = scope.querySelector('#onboarding-model-select');
    const usable = node => node.getClientRects().length && !node.disabled &&
      node.getAttribute('aria-disabled') !== 'true';
    const model = modelRoot && [...modelRoot.querySelectorAll('button,[role="combobox"]')].find(usable);
    const settings = [...scope.querySelectorAll(
      '.author-region-header button,button[aria-label="聊天设置"],button[title="聊天设置"],button[aria-label="Chat settings"]'
    )].find(node => usable(node) && (node.querySelector('svg.lucide-settings,svg.lucide-settings-2') ||
      /^(?:聊天设置|会话设置|设置|Chat settings|Settings)$/i.test(node.getAttribute('aria-label') || node.title)));
    return { model, settings };
  }

  function renderActions() {
    const links = element('div', 'ink-panel-links');
    const controls = originalControls();
    for (const [name, key] of [
      ['模型 · 思考与记忆', 'model'],
      ['完整聊天设置', 'settings']
    ]) {
      if (!controls[key]) continue;
      const open = button(name, () => {
        dismiss(false);
        setTimeout(() => originalControls()[key]?.click(), 0);
      });
      open.append(element('span', '', '›'));
      links.append(open);
    }
    for (const [label, href] of [
      ['编辑 Apex 系统提示词', '/studio/presets/new'],
      ['管理会话预设', '/presets?tab=presets'],
      ['JSON 存档管理', '/chat/manage']
    ]) {
      const link = element('a', '', label);
      link.href = href;
      link.append(element('span', '', '›'));
      links.append(link);
    }
    return links;
  }

  function render() {
    const header = element('div', 'ink-panel-head');
    const title = element('span', 'ink-panel-title', '聊天工具');
    title.id = 'ink-chat-panel-title';
    header.append(title, button('×', () => dismiss(), 'ink-close', '关闭聊天工具'));
    const tabs = element('div', 'ink-panel-tabs');
    for (const [id, name] of [['actions', '会话工具'], ['appearance', '阅读外观']]) {
      const tab = button(name, () => { section = id; render(); });
      tab.setAttribute('aria-pressed', String(id === section));
      tabs.append(tab);
    }
    panel.replaceChildren(header, tabs, section === 'appearance' ? renderAppearance() : renderActions());
  }

  function dismiss(restoreFocus = true) {
    if (!opened) return false;
    opened = false;
    panel?.removeAttribute('data-open');
    trigger?.removeAttribute('data-ink-open');
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus({preventScroll:true});
    return true;
  }

  function openPanel() {
    if (opened) { dismiss(); return; }
    const focused = document.activeElement;
    if (focused?.id === 'chat-input') focused.blur();
    opened = true;
    trigger.dataset.inkOpen = 'true';
    trigger.setAttribute('aria-expanded', 'true');
    render();
    updateDialogViewport();
    panel.dataset.open = '';
  }

  function detachTrigger() {
    dismiss(false);
    trigger?.remove();
    composer?.classList.remove('ink-chat-composer');
    panel?.remove();
    trigger = composer = panel = null;
  }

  function composerParts(input) {
    let fallback;
    for (let row = input?.parentElement, i = 0; row && i < 4; row = row.parentElement, i++) {
      const buttons = [...row.querySelectorAll('button')];
      const native = buttons.find(node => {
        const label = (node.getAttribute('aria-label') || node.title || '').trim();
        return node.querySelector('svg.lucide-braces') ||
          /^(?:(?:插入|打开)?(?:快捷语|快捷短语|快捷指令|指令)|(?:insert |open )?(?:chat )?(?:shortcuts?|commands?))$/i.test(label);
      });
      if (native) return {row, native};
      if (!fallback && buttons.some(node => node !== trigger)) fallback = row;
    }
    return {row: fallback || input?.parentElement, native: null};
  }

  function syncComposer() {
    const {row, native} = composerParts(draft);
    if (native !== shortcuts) {
      shortcuts?.classList.remove('ink-shortcuts-trigger');
      shortcuts = native;
      shortcuts?.classList.add('ink-shortcuts-trigger');
    }
    if (row !== composer || !trigger?.isConnected) {
      detachTrigger();
      if (!row) return;
      composer = row;
      composer.classList.add('ink-chat-composer');
      trigger = button('', openPanel, 'ink-chat-trigger', '聊天工具');
      trigger.title = '聊天工具';
      trigger.setAttribute('aria-controls', 'ink-chat-panel');
      trigger.setAttribute('aria-expanded', 'false');
      panel = element('section', 'ink-chat-panel');
      panel.id = 'ink-chat-panel';
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-labelledby', 'ink-chat-panel-title');
      document.body.append(panel);
    }
    if (!row) return;
    let anchor = native || draft;
    while (anchor.parentElement !== row) anchor = anchor.parentElement;
    if (trigger.nextSibling !== anchor) anchor.before(trigger);
  }

  function syncDialogLayouts() {
    const next = new Set();
    for (const dialog of document.querySelectorAll(openDialogs)) {
      if (dialog === shortcutPopup || dialog.closest('[data-image-viewer]')) continue;
      const classes = dialog.classList;
      let layout;
      if (dialog.matches('[data-slot="drawer-content"][data-swipe-direction="down"]')) layout = 'drawer';
      else if (classes.contains('data-[open]:slide-in-from-bottom')) layout = 'sheet';
      else if (dialog.matches(floatingLayer) && dialog.parentElement.matches(floatingLayer)) {
        // Base UI positions this shell and its original scroll area separately.
        if (dialog.matches(scrollRegion) || dialog.querySelector(scrollRegion)) layout = 'scroll-popover';
      } else if (classes.contains('inset-0') && !classes.contains('top-[50%]')) layout = 'fullscreen';
      else if (dialog.matches('dialog,[role="alertdialog"],[aria-modal="true"]') ||
          classes.contains('fixed') || classes.contains('top-[50%]')) layout = 'center';
      if (layout) {
        next.add(dialog);
        if (dialog.dataset.inkDialogLayout !== layout) dialog.dataset.inkDialogLayout = layout;
      }
    }
    for (const dialog of activeDialogs) {
      if (!next.has(dialog)) dialog.removeAttribute('data-ink-dialog-layout');
    }
    activeDialogs = next;
  }

  function updateDialogViewport() {
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop || 0;
    const left = viewport?.offsetLeft || 0;
    const width = viewport?.width || innerWidth;
    const height = viewport?.height || innerHeight;
    const root = document.documentElement.style;
    setPixels(root, '--ink-viewport-width', width);
    setPixels(root, '--ink-viewport-height', height);
    setPixels(root, '--ink-viewport-top', top);
    setPixels(root, '--ink-viewport-center-x', left + width / 2);
    setPixels(root, '--ink-viewport-center-y', top + height / 2);
    setPixels(root, '--ink-sheet-height', height * .92);
    setPixels(root, '--ink-sheet-bottom', Math.max(0, innerHeight - height - top));
  }

  function setPixels(style, property, value) {
    const pixels = Math.round(value) + 'px';
    if (style.getPropertyValue(property) !== pixels) style.setProperty(property, pixels);
  }

  function syncShortcut() {
    const id = shortcuts?.getAttribute('aria-controls');
    const referenced = id && document.getElementById(id);
    const expanded = shortcuts?.matches('[aria-expanded="true"],[data-popup-open]');
    const isOpen = node => node?.matches?.(
      ':is([role="dialog"],[role="menu"],[role="listbox"]):not([hidden],[data-closed],[data-state="closed"],dialog:not([open]))'
    ) && (expanded || node.matches('[data-open],[data-state="open"],[open]'));
    const fallback = expanded
      ? document.querySelector('[role="dialog"][data-open]:not([data-closed]):is([class~="max-h-[50vh]"][class~="min-w-[120px]"],[class~="max-h-[60vh]"]:has([role="tablist"]))')
      : null;
    const popup = isOpen(referenced) ? referenced : fallback;
    if (popup !== shortcutPopup) {
      if (shortcutPositioner?.hasAttribute('data-ink-shortcut-layer')) {
        shortcutPositioner.removeAttribute('popover');
        shortcutPositioner.removeAttribute('data-ink-shortcut-layer');
      }
      shortcutPopup?.classList.remove('ink-site-shortcuts');
      shortcutPositioner?.classList.remove('ink-site-shortcut-position');
      shortcutPopup = popup || null;
      shortcutPositioner = popup?.closest('[style*="--available-height"]') || popup || null;
      if (shortcutPositioner === document.body || shortcutPositioner === document.documentElement) shortcutPositioner = popup;
      shortcutPopup?.classList.add('ink-site-shortcuts');
      shortcutPositioner?.classList.add('ink-site-shortcut-position');
      if (typeof shortcutPositioner?.showPopover === 'function' && !shortcutPositioner.hasAttribute('popover')) {
        shortcutPositioner.setAttribute('popover', 'manual');
        try {
          shortcutPositioner.showPopover();
          shortcutPositioner.setAttribute('data-ink-shortcut-layer', '');
        } catch {
          shortcutPositioner.removeAttribute('popover');
        }
      }
      const tab = popup && [...popup.querySelectorAll('[role="tab"]')].find(node =>
        /^(?:快捷语|快捷短语|Shortcuts)$/i.test(node.textContent.trim()));
      if (tab && tab.getAttribute('aria-selected') !== 'true') {
        requestAnimationFrame(() => { if (popup === shortcutPopup && tab.isConnected) tab.click(); });
      }
    }
  }

  function hideAvatar() {
    avatar?.removeAttribute('data-ink-revealed');
  }

  function syncAvatar(header) {
    const next = header?.querySelector('button.group.cursor-pointer:has(img)') || null;
    if (next === avatar) return;
    hideAvatar();
    avatar?.classList.remove('ink-reader-avatar');
    avatar = next;
    avatar?.classList.add('ink-reader-avatar');
  }

  function readingPointer(event) {
    if (event.type === 'pointerdown') {
      readingTouch = event.isPrimary && isReadingTap(event.target) ?
        {id:event.pointerId, x:event.clientX, y:event.clientY, time:performance.now()} : null;
      return;
    }
    if (!readingTouch || event.pointerId !== readingTouch.id) return;
    const moved = Math.hypot(event.clientX - readingTouch.x, event.clientY - readingTouch.y) > 10;
    if (moved || event.type === 'pointercancel') { hideAvatar(); readingTouch = null; return; }
    if (event.type === 'pointerup') {
      if (!opened && document.activeElement !== draft && isReadingTap(event.target) &&
          performance.now() - readingTouch.time < 350 &&
          !window.getSelection()?.toString()) avatar?.toggleAttribute('data-ink-revealed');
      readingTouch = null;
    }
  }

  function isReadingTap(target) {
    return reading?.contains(target) &&
      !target.closest?.('a,button,input,textarea,select,[role="button"],[contenteditable]');
  }

  function clearCategoryPanel() {
    if (!categoryPanel) return;
    if (categoryPanel.hasAttribute('data-ink-category-layer')) {
      if (categoryPanel.matches(':popover-open')) categoryPanel.hidePopover();
      categoryPanel.removeAttribute('popover');
      categoryPanel.removeAttribute('data-ink-category-layer');
    }
    categoryToggle?.closest('.ink-home-category-inline')?.classList.remove('ink-home-category-inline');
    categoryPanel.classList.remove('ink-home-categories');
    categoryPanel = categoryToggle = null;
  }

  function syncHomeCategories(isHome) {
    if (isHome) {
      if (categoryPanel?.isConnected && categoryToggle?.isConnected &&
          categoryToggle.getAttribute('aria-expanded') === 'true' &&
          categoryToggle.getAttribute('aria-controls') === categoryPanel.id) return;
      clearCategoryPanel();
      for (const toggle of document.querySelectorAll('button[aria-expanded="true"][aria-controls]')) {
        const target = document.getElementById(toggle.getAttribute('aria-controls'));
        if (!target?.parentElement?.contains(toggle)) continue;
        const grouped = target.matches('[class~="bg-popover"],[class~="overscroll-contain"]') &&
          target.querySelector('[role="group"] button[aria-pressed]');
        const sitePanel = target.matches('[class~="top-full"][class~="bg-popover"][class~="overscroll-contain"]');
        if (!grouped && !(sitePanel && target.querySelector('button[aria-pressed]'))) continue;
        categoryToggle = toggle;
        categoryPanel = target;
        target.classList.add('ink-home-categories');
        // Keep the site's DOM and click handlers while escaping clipped or transformed ancestors.
        if (typeof target.showPopover === 'function' && !target.hasAttribute('popover')) {
          target.setAttribute('popover', 'manual');
          target.setAttribute('data-ink-category-layer', '');
          target.showPopover();
        } else if (!target.hasAttribute('popover')) target.parentElement.classList.add('ink-home-category-inline');
        return;
      }
    }
    clearCategoryPanel();
  }

  function hasOpenLayers() {
    return opened || activeDialogs.size || shortcutPositioner || categoryPanel;
  }

  function scheduleViewport() {
    if (viewportFrame || !hasOpenLayers()) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0;
      if (hasOpenLayers()) updateDialogViewport();
    });
  }

  function refresh() {
    const path = location.pathname.replace(/\/$/, '');
    syncHomeCategories(path === '');
    const postPage = /^\/post\/[^/]+(?:\/media\/[^/]+)?$/.test(path);
    document.documentElement.toggleAttribute('data-ink-post-route', postPage);
    const chatPage = path === '/chat' || path.startsWith('/chat/');
    if (chatPage !== document.documentElement.hasAttribute('data-ink-chat-route')) {
      document.documentElement.toggleAttribute('data-ink-chat-route', chatPage);
      if (chatPage) styleTheme();
    }
    const route = /^\/chat(?:\/[^/]+)?$/.test(path);
    const next = route ? document.getElementById('vlist') : null;
    if (next !== reading) {
      readingObserver.disconnect();
      rangeCache = new WeakMap();
      reading?.classList.remove('ink-chat-reading');
      reading = next;
      if (reading) {
        reading.classList.add('ink-chat-reading');
        styleReading();
        if (hasHighlight) readingObserver.observe(reading, {childList:true, characterData:true, subtree:true});
      }
      scheduleDialogue();
    }
    draft = route ? document.getElementById('chat-input') : null;
    syncComposer();
    syncShortcut();
    syncDialogLayouts();
    const shell = draft ? draft.closest('.app-chat-shell') || document : null;
    const modelRoot = shell && shell.querySelector('#onboarding-model-select');
    const header = shell && shell.querySelector('.author-region-header');
    const bar = modelRoot && !modelRoot.closest('.author-region-header') ? modelRoot.parentElement : null;
    if (modelBar !== bar) {
      modelBar?.classList.remove('ink-site-model-bar');
      modelBar = bar;
      modelBar?.classList.add('ink-site-model-bar');
    }
    if (nativeHeader !== header) {
      nativeHeader?.classList.remove('ink-site-chat-header');
      nativeHeader = header || null;
      nativeHeader?.classList.add('ink-site-chat-header');
    }
    syncAvatar(header || null);
    if (hasOpenLayers()) updateDialogViewport();
    window.inkChatForum?.sync(path);
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; refresh(); });
  }

  new MutationObserver(records => {
    if (records.some(({target, type}) => {
      if (panel?.contains(target) || reading?.contains(target)) return false;
      if (composer?.contains(target) && draft?.isConnected && shortcuts?.isConnected && trigger?.isConnected) {
        return type === 'attributes' && target === shortcuts;
      }
      return true;
    })) schedule();
  }).observe(document.body, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['open', 'hidden', 'data-state', 'data-open', 'data-closed', 'data-ending-style', 'data-side', 'data-align',
      'aria-modal', 'aria-label', 'aria-controls', 'aria-expanded', 'data-popup-open']
  });
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel']) {
    document.addEventListener(type, readingPointer, {capture:true, passive:true});
  }
  document.addEventListener('scroll', event => {
    if (event.target === reading || reading?.contains(event.target)) hideAvatar();
    if (categoryPanel && !categoryPanel.contains(event.target)) scheduleViewport();
  }, {capture:true, passive:true});
  document.addEventListener('focusin', event => {
    if (event.target.id === 'chat-input') hideAvatar();
  });
  document.addEventListener('load', event => {
    if (event.target.matches?.(forumImage + ', ' + sharedImage)) schedule();
  }, true);
  document.addEventListener('error', event => {
    const image = event.target;
    if (image.matches?.(sharedImage)) {
      if (!image.matches('[aria-hidden="true"]')) window.inkChatForum?.rememberSource(image);
      schedule();
      return;
    }
    if (!image.matches?.(forumImage)) return;
    window.inkChatForum?.rememberSource(image);
    schedule();
    if (!image.hasAttribute('srcset') || !image.currentSrc || image.currentSrc === image.src) return;
    // Try the src supplied by the site. A second error goes to its existing error handler.
    event.stopImmediatePropagation();
    image.removeAttribute('srcset');
  }, true);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('button');
    if (!button || !event.isTrusted || !document.documentElement.hasAttribute('data-ink-chat-route')) return;
    if (!['导出对话','Export conversation','Export chat'].includes(button.textContent.trim())) return;
    if (!button.closest('[role="dialog"],[role="alertdialog"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    location.href = 'inkchat-browser://export';
  }, true);
  document.addEventListener('pointerdown', event => {
    if (opened && !panel.contains(event.target) && !trigger.contains(event.target)) dismiss(false);
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && dismiss()) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  addEventListener('popstate', schedule);
  addEventListener('resize', scheduleViewport, {passive:true});
  window.visualViewport?.addEventListener('resize', scheduleViewport, {passive:true});
  window.visualViewport?.addEventListener('scroll', scheduleViewport, {passive:true});
  window.inkChatAppearance = {
    refresh(css) { ensureStyles(css); schedule(); },
    dismiss
  };
  refresh();
})();
