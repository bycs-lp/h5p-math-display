/**
 * Build default MathJax configuration.
 *
 * @param {string} libraryPath Library base path.
 * @returns {object} MathJax config.
 */
const buildMathJaxConfig = (libraryPath) => applyLocalAssets({
  chtml: {
    matchFontHeight: true, // True to scale the math to match the ex-height of the surrounding font.
    adaptiveCSS: true, // True means only produce CSS that is used in the processed equations.
  },
  options: {
    enableMenu: false,
    ignoreHtmlClass: 'ckeditor',
    processHtmlClass: 'tex2jax_process',
    enableExplorer: true,
    enableExplorerHelp: false,
    worker: {
      path: `${libraryPath}/dist/sre`, // Full path to bundle/a11y/sre.
      maps: `${libraryPath}/dist/sre/mathmaps`, // Full path to SRE's speech rules.
      worker: 'speech-worker.js', // Name of worker script to load as a web worker.
      debug: false, // True to include debugging messages in the browser console about
      //   the communications between the page, worker pool, and workers.
    },
  },
}, libraryPath);

/**
 * Apply paths and settings controlled by this library.
 *
 * @param {object} config MathJax configuration.
 * @param {string} libraryPath Library base path.
 * @returns {object} MathJax configuration.
 */
const applyLocalAssets = (config, libraryPath) => {
  config.chtml = config.chtml || {};
  config.chtml.fontURL = `${libraryPath}/dist/mathjax-newcm-font/chtml/woff2`;
  config.startup = config.startup || {};
  config.startup.typeset = false;

  return config;
};

export default buildMathJaxConfig;
export {applyLocalAssets};
