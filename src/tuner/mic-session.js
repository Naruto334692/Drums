/* Управление запросом микрофона: отмена pending-разрешения и освобождение запоздавшего MediaStream. */
(function (root) {
  'use strict';

  function stopTracks(stream) {
    if (!stream || typeof stream.getTracks !== 'function') return;
    try {
      stream.getTracks().forEach(function (track) {
        try {
          if (track && typeof track.stop === 'function') track.stop();
        } catch (e) {
          /* один сломанный track не должен мешать остановке остальных */
        }
      });
    } catch (e) {
      /* MediaStream мог быть уже освобождён платформой */
    }
  }

  function create() {
    var generation = 0;
    var pending = false;
    var active = null;

    function notifyError(callback, error) {
      if (typeof callback !== 'function') return;
      try {
        callback(error);
      } catch (e) {
        /* обработчик интерфейса не должен превращать отказ микрофона в unhandled rejection */
      }
    }

    function start(acquire, onReady, onError) {
      if (pending || active) return Promise.resolve(false);
      if (typeof acquire !== 'function') {
        return Promise.reject(new TypeError('Не задан источник микрофона.'));
      }

      var ticket = ++generation;
      pending = true;

      return Promise.resolve()
        .then(acquire)
        .then(function (stream) {
          /* Вкладка могла потерять фокус, пока ОС показывала диалог разрешения. */
          if (ticket !== generation) {
            stopTracks(stream);
            return false;
          }
          if (!stream || typeof stream.getTracks !== 'function') {
            throw new TypeError('Микрофон не вернул корректный MediaStream.');
          }

          pending = false;
          active = stream;
          try {
            if (typeof onReady === 'function') onReady(stream);
            return active === stream;
          } catch (error) {
            if (active === stream) active = null;
            stopTracks(stream);
            notifyError(onError, error);
            return false;
          }
        })
        .catch(function (error) {
          if (ticket === generation) {
            pending = false;
            notifyError(onError, error);
          }
          return false;
        });
    }

    function stop() {
      generation += 1;
      pending = false;
      var previous = active;
      active = null;
      stopTracks(previous);
    }

    return {
      start: start,
      stop: stop,
      isStarting: function () { return pending; },
      isActive: function () { return active !== null; },
      isCurrent: function (stream) { return active === stream; },
    };
  }

  var api = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TunerMicSession = api;
})(typeof window !== 'undefined' ? window : this);
