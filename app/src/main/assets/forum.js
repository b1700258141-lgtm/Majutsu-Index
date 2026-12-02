(() => {
  if (window.inkChatForum) return;

  const picker = '[data-slot="drawer-content"][data-open]:not([hidden],[data-closed])';
  const optionList = '[class~="max-h-[60dvh]"][class~="overflow-y-auto"]';
  const photo = '.swiper-zoom-container';
  const sharedViewer = '[data-image-viewer]';
  const postViewer = '.bg-black > .swiper.h-full';
  const sharedPhoto = photo + ' > .swiper-zoom-target';
  const sources = new WeakMap();
  let drawer, gallery, sharedGallery;

  function rememberSource(image, slide = image.closest('.swiper-slide'), preview = '') {
    if (!slide || !image.getAttribute('src')) return;
    const primary = image.src;
    const known = sources.get(slide);
    const fallback = image.complete && image.naturalWidth && image.currentSrc !== primary ? image.currentSrc : '';
    sources.set(slide, {
      primary,
      fallback: fallback || (preview !== primary ? preview : '') || (known?.primary === primary ? known.fallback : '')
    });
  }

  function syncDrawer(path) {
    const next = /^\/(forum|topics|explore)(\/|$)/.test(path) ?
      [...document.querySelectorAll(picker)].find(node =>
        node.querySelector(optionList + ' .grid button[aria-pressed]')) : null;
    if (next === drawer) return;
    if (drawer?.classList.contains('ink-forum-drawer')) {
      if (drawer.hasAttribute('data-ink-forum-layer')) {
        drawer.removeAttribute('popover');
        drawer.removeAttribute('data-ink-forum-layer');
      }
      drawer.classList.remove('ink-forum-drawer');
    }
    drawer = next;
    if (!drawer) return;
    drawer.classList.add('ink-forum-drawer');
    if (typeof drawer.showPopover === 'function' && !drawer.hasAttribute('popover')) {
      drawer.setAttribute('popover', 'manual');
      try {
        drawer.showPopover();
        drawer.setAttribute('data-ink-forum-layer', '');
      } catch {
        drawer.removeAttribute('popover');
      }
    }
  }

  function makeButton(label, text, click) {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.textContent = text;
    handleTap(button, click);
    return button;
  }

  function handleTap(button, action) {
    let touch, handledAt = -Infinity;
    button.addEventListener('pointerdown', event => {
      if (event.pointerType === 'touch') touch = event;
    });
    button.addEventListener('pointercancel', () => { touch = null; });
    button.addEventListener('pointerup', event => {
      const start = touch;
      touch = null;
      if (button.disabled || start?.pointerId !== event.pointerId ||
          Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 12) return;
      handledAt = performance.now();
      action();
    });
    button.addEventListener('click', event => {
      // Touch input can deliver pointerup alone or follow it with a synthesized click.
      const fromTouch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
      if (!button.disabled && !(fromTouch && performance.now() - handledAt < 500)) action();
    });
  }

  function makeGallery(swiper, initialIndex, getPhoto) {
    const stage = document.createElement('div');
    stage.className = 'ink-forum-media';
    const surface = document.createElement('div');
    surface.className = 'ink-forum-media-surface';
    const image = document.createElement('img');
    image.draggable = false;
    image.alt = '';
    const status = document.createElement('button');
    status.type = 'button';
    status.className = 'ink-forum-media-status';
    const controls = document.createElement('div');
    controls.className = 'ink-forum-media-controls';
    const previous = makeButton('上一张', '‹', () => move(-1));
    const next = makeButton('下一张', '›', () => move(1));
    const zoom = makeButton('放大或还原图片', '＋', () => setZoom(scale > 1 ? 1 : 2));
    const count = document.createElement('output');
    count.setAttribute('aria-live', 'polite');
    surface.append(image);
    controls.append(previous, count, next, zoom);
    stage.append(surface, status, controls);
    swiper.after(stage);

    const pointers = new Map();
    let slides = [], index = initialIndex, site, selected, source, attempted, triedAlternative;
    let scale = 1, x = 0, y = 0, start, pinch;
    let moving = false;

    function setZoom(value) {
      scale = Math.max(1, Math.min(4, value));
      const ratio = Math.min(stage.clientWidth / image.naturalWidth, stage.clientHeight / image.naturalHeight);
      const limitX = image.naturalWidth ? Math.max(0, (ratio * image.naturalWidth * scale - stage.clientWidth) / 2) : 0;
      const limitY = image.naturalHeight ? Math.max(0, (ratio * image.naturalHeight * scale - stage.clientHeight) / 2) : 0;
      x = Math.max(-limitX, Math.min(limitX, x));
      y = Math.max(-limitY, Math.min(limitY, y));
      image.style.transform = scale > 1 ? 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')' : '';
      zoom.textContent = scale > 1 ? '−' : '＋';
    }

    function load(url) {
      attempted = url;
      if (image.src === url && image.complete && image.naturalWidth) {
        status.hidden = true;
        zoom.disabled = false;
        return;
      }
      status.disabled = true;
      status.textContent = '正在加载图片…';
      status.hidden = false;
      zoom.disabled = true;
      image.src = url;
    }

    function loadSelected() {
      triedAlternative = false;
      load(source.primary);
    }

    function show() {
      const slide = slides[index];
      const imageSurface = getPhoto(slide);
      stage.hidden = !imageSurface;
      swiper.classList.toggle('ink-forum-media-covered', !!imageSurface);
      if (!imageSurface) {
        selected = source = attempted = null;
        image.removeAttribute('src');
        return;
      }
      const candidate = sources.get(slide);
      const changed = slide !== selected || candidate?.primary !== source?.primary;
      const recovered = candidate?.fallback && candidate.fallback !== source?.fallback &&
        !status.hidden && !status.disabled;
      source = candidate;
      if (changed) {
        if (slide !== selected) setZoom(1);
        selected = slide;
        if (source) loadSelected();
        else {
          image.removeAttribute('src');
          status.textContent = '图片加载失败，点此重试';
          status.disabled = false;
          status.hidden = false;
          zoom.disabled = true;
        }
      } else if (recovered) loadSelected();
      previous.disabled = index === 0;
      next.disabled = index >= slides.length - 1;
      const position = (index + 1) + ' / ' + slides.length;
      if (count.value !== position) count.value = position;
    }

    function syncSiteIndex() {
      if (moving || !Number.isInteger(site?.activeIndex)) return;
      index = Math.max(0, Math.min(slides.length - 1, site.activeIndex));
      show();
    }

    function move(offset) {
      const target = index + offset;
      if (target < 0 || target >= slides.length) return;
      index = target;
      // Site controls, media URLs and video state continue to follow the selected slide.
      moving = true;
      try { site?.slideTo(index, 0); } finally { moving = false; }
      show();
    }

    function refresh() {
      slides = [...swiper.querySelectorAll(':scope > .swiper-wrapper > .swiper-slide')];
      if (swiper.swiper !== site) {
        site?.off('activeIndexChange', syncSiteIndex);
        site = swiper.swiper;
        site?.on('activeIndexChange', syncSiteIndex);
        if (site?.initialized && Number.isInteger(site.activeIndex)) index = site.activeIndex;
      }
      index = Math.max(0, Math.min(slides.length - 1, index));
      for (const slide of slides) {
        const container = getPhoto(slide);
        if (!container) continue;
        const native = container.querySelector(':scope > img[src]:not([aria-hidden="true"])');
        const preview = container.querySelector(':scope > img[src][aria-hidden="true"]');
        if (native) rememberSource(native, slide, preview?.currentSrc || preview?.src);
        else if (preview && !sources.has(slide)) rememberSource(preview, slide);
      }
      show();
    }

    image.addEventListener('load', () => {
      status.hidden = true;
      zoom.disabled = false;
    });
    image.addEventListener('error', () => {
      const alternative = attempted === source?.primary ? source?.fallback : source?.primary;
      if (!triedAlternative && alternative && alternative !== attempted) {
        triedAlternative = true;
        load(alternative);
      } else {
        status.textContent = '图片加载失败，点此重试';
        status.disabled = false;
      }
    });
    handleTap(status, () => {
      if (source) {
        image.removeAttribute('src');
        loadSelected();
      } else location.reload();
    });

    function pointerDistance() {
      const [first, second] = pointers.values();
      return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
    }

    surface.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      surface.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, event);
      if (pointers.size === 1) start = event;
      if (pointers.size === 2) {
        start = null;
        pinch = {distance: Math.max(1, pointerDistance()), scale};
      }
    });
    surface.addEventListener('pointermove', event => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      pointers.set(event.pointerId, event);
      if (pinch && pointers.size >= 2) setZoom(pinch.scale * pointerDistance() / pinch.distance);
      else if (scale > 1) {
        x += event.clientX - last.clientX;
        y += event.clientY - last.clientY;
        setZoom(scale);
      }
    });
    function release(event) {
      if (!pointers.delete(event.pointerId)) return;
      pinch = null;
      if (event.type === 'pointerup' && start && scale === 1) {
        const dx = event.clientX - start.clientX;
        const dy = event.clientY - start.clientY;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
      }
      start = null;
    }
    surface.addEventListener('pointerup', release);
    surface.addEventListener('pointercancel', release);
    surface.addEventListener('lostpointercapture', release);

    return {
      swiper, refresh,
      remove() {
        site?.off('activeIndexChange', syncSiteIndex);
        swiper.classList.remove('ink-forum-media-covered');
        stage.remove();
      }
    };
  }

  function syncGallery(current, swiper, index, getPhoto) {
    if (!swiper || swiper !== current?.swiper) {
      current?.remove();
      current = swiper ? makeGallery(swiper, index, getPhoto) : null;
    }
    current?.refresh();
    return current;
  }

  // Some WebViews deliver a stationary pointer gesture without synthesizing a click.
  // Retry through the site's own handler, including its image reveal checks.
  let entryTouch, entryClick, forwardedEntry;
  function clearEntryClick() {
    clearTimeout(entryClick?.timer);
    entryClick = null;
  }

  document.addEventListener('pointerdown', event => {
    clearEntryClick();
    entryTouch = null;
    forwardedEntry = null;
    if (event.pointerType !== 'touch' || !event.isPrimary ||
        event.target.closest?.('a,button,[data-image-viewer],.ink-forum-media')) return;
    const path = location.pathname;
    let target;
    if (/^\/gallery\/[^/]+\/?$/.test(path)) {
      target = event.target.closest?.('.swiper-slide .cursor-pointer[style*="aspect-ratio"]');
      if (!target?.querySelector('img')) return;
    } else if (/^\/(forum|topics|explore|post)(\/|$)/.test(path)) {
      target = event.target.closest?.('.cursor-pointer[role="button"][aria-label]');
      if (!target?.querySelector('img[class~="transition-[filter,transform]"]')) return;
    }
    if (target) entryTouch = {target, path, id:event.pointerId, x:event.clientX, y:event.clientY};
  }, {capture:true, passive:true});

  for (const type of ['pointermove','pointercancel','pointerup']) {
    document.addEventListener(type, event => {
      const tap = entryTouch;
      if (!tap || tap.id !== event.pointerId) return;
      if (event.type === 'pointercancel' || Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 12) {
        entryTouch = null;
      } else if (event.type === 'pointerup') {
        entryTouch = null;
        entryClick = {target:tap.target, timer:setTimeout(() => {
          entryClick = null;
          if (location.pathname === tap.path && tap.target.isConnected &&
              !document.querySelector(sharedViewer) && !document.querySelector(postViewer)) {
            forwardedEntry = {target:tap.target, time:performance.now()};
            tap.target.click();
          }
        }, 160)};
      }
    }, {capture:true, passive:true});
  }
  document.addEventListener('click', event => {
    if (entryClick?.target.contains(event.target)) clearEntryClick();
    if (event.isTrusted && forwardedEntry?.target.contains(event.target) &&
        performance.now() - forwardedEntry.time < 500) {
      // Ignore only the delayed click from this gesture. A new touch starts fresh.
      forwardedEntry = null;
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  window.inkChatForum = {
    rememberSource,
    dismiss() {
      const button = document.querySelector(sharedViewer + ' > .fixed.top-0 button[aria-label]');
      if (!button) return false;
      button.click();
      return true;
    },
    sync(path) {
      syncDrawer(path);
      const route = path.match(/^\/post\/[^/]+(?:\/media\/(\d+))?$/);
      gallery = syncGallery(gallery, route && !window.inkChatPostMedia?.usesNative() && document.querySelector(postViewer),
        Math.max(0, Number(route?.[1] || 1) - 1), slide => slide?.querySelector(photo));
      // The shared viewer also renders authorization masks and multi-layer images.
      // Its plain zoom target is a direct child, while composited images are nested.
      sharedGallery = syncGallery(sharedGallery, document.querySelector(sharedViewer + ' .image-viewer-swiper'),
        0, slide => slide?.querySelector(sharedPhoto));
    }
  };
})();
