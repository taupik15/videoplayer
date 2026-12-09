/* VideoPlayer v12.0.1 — Centralized Exclusive Media Playback Coordinator.
 * Ensures independent media players (#player, #vview, #petikPreviewVideo, etc.)
 * never play overlapping audio simultaneously, while strictly preserving
 * synchronized video companion tracks (#vviewAudio, #petikPreviewAudio).
 *
 * Companion audio elements MUST NOT be registered here and MUST NOT be directly
 * paused or muted by this coordinator; pausing the master video triggers its
 * existing bindPreviewAudio() / bindRemoteVocalPreviewAudio() pause handler. */
(function (root) {
  "use strict";

  var COMPANION_IDS = { vviewAudio: true, petikPreviewAudio: true };

  function isCompanionElement(el) {
    return !!(el && el.id && COMPANION_IDS[el.id]);
  }

  function createCoordinator() {
    var masters = [];
    var listeners = new Map();
    var activeMaster = null;

    function pauseOtherMasters(sourceEl) {
      activeMaster = sourceEl || null;
      masters.forEach(function (el) {
        if (!el || el === sourceEl) return;
        try {
          if (!el.paused) el.pause();
        } catch (e) {}
      });
    }

    function register(el) {
      if (!el || typeof el.addEventListener !== "function") return false;
      if (isCompanionElement(el)) return false;
      if (masters.indexOf(el) >= 0) return true;
      var onPlay = function () {
        pauseOtherMasters(el);
      };
      el.addEventListener("play", onPlay);
      masters.push(el);
      listeners.set(el, onPlay);
      return true;
    }

    function unregister(el) {
      var idx = masters.indexOf(el);
      if (idx < 0) return false;
      var fn = listeners.get(el);
      if (fn && el && typeof el.removeEventListener === "function") {
        try { el.removeEventListener("play", fn); } catch (e) {}
      }
      masters.splice(idx, 1);
      listeners.delete(el);
      if (activeMaster === el) activeMaster = null;
      return true;
    }

    function pauseAll(exceptEl) {
      pauseOtherMasters(exceptEl || null);
    }

    function getMasters() {
      return masters.slice();
    }

    function getActive() {
      return activeMaster;
    }

    function destroy() {
      masters.slice().forEach(unregister);
      activeMaster = null;
    }

    return {
      register: register,
      unregister: unregister,
      pauseAll: pauseAll,
      getMasters: getMasters,
      getActive: getActive,
      isCompanionElement: isCompanionElement,
      destroy: destroy
    };
  }

  var api = {
    createCoordinator: createCoordinator,
    isCompanionElement: isCompanionElement
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else if (root) {
    api.shared = createCoordinator();
    root.VPMediaCoordinator = api;
  }
})(typeof self !== "undefined" ? self : this);
