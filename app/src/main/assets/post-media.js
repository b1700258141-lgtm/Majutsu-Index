(function () {
  if (window.inkChatPostMedia || !window.MajutsuPostMedia) return;

  var postRoute = /^(\/post\/[a-zA-Z0-9_-]+)(?:\/media\/(\d+))?\/?$/;
  var active, acknowledged, closed, pending, forcePacket, last = '';

  function findGallery(route) {
    var wrappers = document.querySelectorAll('.swiper-wrapper');
    for (var i = 0; i < wrappers.length; i++) {
      var wrapper = wrappers[i];
      var carousel = wrapper.parentElement;
      var parent = carousel && carousel.parentElement;
      if (!parent || !parent.classList.contains('bg-black')) continue;

      var header = Array.from(parent.children).find(function (node) {
        return node.classList.contains('top-0') && node.querySelector('button');
      });
      if (!header) continue;

      var slides = Array.from(wrapper.children).filter(function (node) {
        return node.classList.contains('swiper-slide');
      });
      if (!slides.length || slides.length > 150) continue;
      var photos = slides.map(function (slide) {
        return slide.querySelector('.swiper-zoom-container');
      });
      if (photos.some(function (node) { return !node; })) continue;

      var images = photos.map(function (photo) {
        var image = photo.querySelector('img[src]');
        return image ? Array.from(new Set([image.currentSrc, image.src].filter(Boolean))) : [];
      });
      var site = carousel.swiper;
      var current = slides.findIndex(function (slide) { return slide.classList.contains('swiper-slide-active'); });
      var index = site && site.initialized && Number.isInteger(site.activeIndex) ? site.activeIndex :
        current >= 0 ? current : Number(route[2] || 1) - 1;
      return {wrapper:wrapper, button:header.querySelector('button'), images:images, index:index, post:route[1]};
    }
    return null;
  }

  function scan() {
    pending = false;
    var route = location.pathname.match(postRoute);
    var next = route && findGallery(route);
    active = next && next.wrapper !== closed ? next : null;
    if (!active || active.wrapper !== acknowledged) acknowledged = null;
    if (closed && !closed.isConnected) closed = null;
    var message = active ? JSON.stringify({post:route[1], index:active.index, images:active.images}) : '';
    if (message !== last || forcePacket) {
      last = message;
      window.MajutsuPostMedia.postMessage(message);
    }
    forcePacket = false;
  }

  function refresh(force) {
    if (force === true) forcePacket = true;
    if (!pending && (last || forcePacket || postRoute.test(location.pathname))) {
      pending = true;
      requestAnimationFrame(scan);
    }
  }

  new MutationObserver(refresh).observe(document, {
    childList:true, subtree:true, attributes:true, attributeFilter:['src','srcset']
  });
  document.addEventListener('load', refresh, true);
  document.addEventListener('error', refresh, true);
  window.addEventListener('popstate', refresh);
  window.MajutsuPostMedia.onmessage = function (event) {
    if (active && event.data === active.post && acknowledged !== active.wrapper) {
      acknowledged = active.wrapper;
      if (window.inkChatAppearance) window.inkChatAppearance.refresh();
    }
  };

  window.inkChatPostMedia = {
    refresh:refresh,
    usesNative:function () {
      return !!(active && acknowledged === active.wrapper);
    },
    close:function () {
      if (!active || !active.button.isConnected) return false;
      var gallery = active;
      closed = gallery.wrapper;
      active = acknowledged = null;
      last = '';
      gallery.button.click();
      return true;
    }
  };
  refresh();
})();
