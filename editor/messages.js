// Loads the texts of the blocks in the language from the address; English has the plain file.
(function () {
  var known = [/* languages */];
  var locale = new URLSearchParams(location.search).get("locale") || "";
  var name = [locale, locale.split("_")[0]].find(function (x) { return known.indexOf(x) >= 0; });
  document.write('<script src="ode/messages' + (name ? "_" + name : "") + '.nocache.js"><\/script>');
})();
