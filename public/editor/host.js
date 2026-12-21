// The first script of the editor's page: connects it to the application around it.
window.aiaStore = parent.aiaStore;
window.alert = function (text) { parent.alert(text); };
window.confirm = function (text) { return parent.confirm(text); };
