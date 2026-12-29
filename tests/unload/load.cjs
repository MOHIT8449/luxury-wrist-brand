// plate-scan.js is a browser file; its reading part also works in node. (The test folder is "type": "module".)
const m = {exports: {}}; new Function('module', require('fs').readFileSync(require('path').join(__dirname, '../../plate-scan.js'), 'utf8'))(m); module.exports = m.exports;
