const util = require('node:util');

module.exports = function flash() {
  return function flashMiddleware(req, res, next) {
    if (req.flash) return next();

    req.flash = function flashMessage(type, message) {
      if (!this.session) throw new Error('req.flash() requires sessions');
      const messages = this.session.flash = this.session.flash || {};

      if (type && message) {
        if (arguments.length > 2) {
          message = util.format.apply(undefined, Array.prototype.slice.call(arguments, 1));
        }
        if (Array.isArray(message)) {
          message.forEach(value => {
            (messages[type] = messages[type] || []).push(value);
          });
          return messages[type].length;
        }
        return (messages[type] = messages[type] || []).push(message);
      }

      if (type) {
        const queued = messages[type];
        delete messages[type];
        return queued || [];
      }

      this.session.flash = {};
      return messages;
    };

    next();
  };
};
