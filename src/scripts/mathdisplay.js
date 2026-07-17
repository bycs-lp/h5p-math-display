/** @namespace H5P */

import buildMathJaxConfig, {applyLocalAssets} from './config.js';

const MATHJAX_VERSION = '4.1.3';
const MATHJAX_PROMISE_KEY = 'h5pMathDisplayMathJaxPromise';
const HOST_CONFIG_WAIT_TIMEOUT = 1000;
const MATHJAX_WAIT_TIMEOUT = 30000;

/**
 * Determine whether a value is an initialized MathJax runtime.
 *
 * @param {*} value Value to inspect.
 * @returns {boolean} Whether the value is a MathJax runtime.
 */
const isMathJaxRuntime = (value) => Boolean(
  value &&
  typeof value.version === 'string' &&
  value.startup?.promise &&
  typeof value.typesetClear === 'function' &&
  typeof value.typesetPromise === 'function'
);

class MathDisplay extends H5P.EventDispatcher {

  constructor() {
    super();

    this.mathjax = undefined;
    this.updating = null;

    /*
     * Initialize MathDisplay if document has loaded and thus H5PIntegration is set.
     * It might be faster to start loading MathJax/the renderer earlier, but in that
     * case we need a mechanism to detect the availability of H5PIntegration for
     * getting the source.
     */
    H5P.jQuery(document).ready(() => this.initialize());
  }

  /**
   * Initialize MathDisplay with settings that host may have set in ENV
   */
  initialize() {
    // Get settings from host
    this.settings = H5P.getLibraryConfig('H5P.MathDisplay') || {};

    if (this.settings.parent !== undefined) {
      console.error('Beep bop! This was disabled since no one knew what it was actually used for @ H5P.MathDisplay');
    }

    // If h5p-container is not set, we're in an editor that may still be loading, hence document
    this.container = this.settings.container ||
      document.getElementsByClassName('h5p-container')[0] ||
      document;

    // Load MathJax dynamically.
    const settings = this.settings.renderer?.mathjax || null;
    const libraryPath = H5P.getLibraryPath('H5P.MathDisplay-1.0');

    this.loadMathJax(libraryPath, settings)
      .then((mathjax) => {
        this.mathjax = mathjax;
        this.mathjax.typesetClear([this.container]);
        return this.mathjax.typesetPromise([this.container]);
      })
      .then(() => {
        this.startMutationObserver();

        try {
          H5P.instances[0].trigger('resize');
        }
        catch (e) {
          // Do nothing if it fails.
        }
      })
      .catch((error) => {
        console.error('Could not initialize MathJax.', error);
      });
  }

  /**
   * Load MathJax once per window or reuse an existing runtime.
   *
   * @param {string} libraryPath Library base path.
   * @param {object} settings MathJax in-line configuration options.
   * @returns {Promise<object>} Promise resolving with the MathJax runtime.
   */
  loadMathJax(libraryPath, settings) {
    if (window[MATHJAX_PROMISE_KEY]) {
      return window[MATHJAX_PROMISE_KEY];
    }

    let load;
    if (isMathJaxRuntime(window.MathJax)) {
      load = Promise.resolve(window.MathJax);
    }
    else if (window.M?.cfg && typeof window.require === 'function') {
      // Use host-integrated MathJax loading when an AMD loader is present.
      load = this.loadHostMathJax(libraryPath).then((mathjax) => (
        mathjax || this.initializeMathJax(libraryPath, settings)
      ));
    }
    else {
      load = this.initializeMathJax(libraryPath, settings);
    }

    window[MATHJAX_PROMISE_KEY] = load
      .then((mathjax) => this.prepareMathJaxRuntime(mathjax, libraryPath))
      .catch((error) => {
        delete window[MATHJAX_PROMISE_KEY];
        throw error;
      });

    return window[MATHJAX_PROMISE_KEY];
  }

  /**
   * Prefer a host-provided MathJax loader when available.
   *
   * @param {string} libraryPath Library base path.
   * @returns {Promise<object|null>} Promise resolving with a runtime or null.
   */
  loadHostMathJax(libraryPath) {
    return new Promise((resolve) => {
      window.require(
        ['filter_mathjaxloader/loader'],
        resolve,
        () => resolve(null)
      );
    }).then((loader) => {
      if (!loader || typeof loader.loadMathJax !== 'function') {
        return null;
      }

      const startTime = Date.now();
      const load = () => {
        if (window.MathJax && !isMathJaxRuntime(window.MathJax)) {
          applyLocalAssets(window.MathJax, libraryPath);
        }

        return loader.loadMathJax().catch((error) => {
          if (error.message !== 'URL to MathJax not set.' || Date.now() - startTime >= HOST_CONFIG_WAIT_TIMEOUT) {
            throw error;
          }

          return new Promise((resolve) => setTimeout(resolve, 25)).then(load);
        });
      };

      return load().then(() => this.waitForMathJaxRuntime());
    });
  }

  /**
   * Initialize MathJax after other page loaders had a chance to register.
   *
   * @param {string} libraryPath Library base path.
   * @param {object} settings MathJax in-line configuration options.
   * @returns {Promise<object>} Promise resolving with the MathJax runtime.
   */
  initializeMathJax(libraryPath, settings) {
    if (isMathJaxRuntime(window.MathJax)) {
      return Promise.resolve(window.MathJax);
    }

    if (window.MathJax && typeof window.MathJax === 'object') {
      return this.waitForMathJaxRuntime();
    }

    const config = buildMathJaxConfig(libraryPath);

    // Add host configuration before loading the actual file.
    if (settings && settings.config) {
      this.extend(config, settings.config);
    }

    applyLocalAssets(config, libraryPath);
    window.MathJax = config;

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.type = 'text/javascript';
      script.src = `${libraryPath}/dist/mathjax.js`;
      script.async = true;
      const rejectLoad = (error) => {
        if (window.MathJax === config) {
          delete window.MathJax;
        }

        reject(error);
      };
      script.onload = () => {
        if (!isMathJaxRuntime(window.MathJax)) {
          rejectLoad(new Error('The MathJax script did not create a runtime.'));
          return;
        }

        resolve(window.MathJax);
      };
      script.onerror = () => rejectLoad(new Error(`Could not load MathJax from ${script.src}.`));

      document.body.appendChild(script);
    });
  }

  /**
   * Wait for a MathJax runtime that is being loaded by another integration.
   *
   * @returns {Promise<object>} Promise resolving with the MathJax runtime.
   */
  waitForMathJaxRuntime() {
    const startTime = Date.now();

    return new Promise((resolve, reject) => {
      const checkRuntime = () => {
        if (isMathJaxRuntime(window.MathJax)) {
          resolve(window.MathJax);
          return;
        }

        if (Date.now() - startTime >= MATHJAX_WAIT_TIMEOUT) {
          reject(new Error('Timed out while waiting for the existing MathJax loader.'));
          return;
        }

        setTimeout(checkRuntime, 25);
      };

      checkRuntime();
    });
  }

  /**
   * Wait for MathJax startup and ensure that mhchem is available.
   *
   * Local extension paths are only applied to the bundled MathJax version.
   * A foreign runtime must load extensions matching its own version.
   *
   * @param {object} mathjax MathJax runtime.
   * @param {string} libraryPath Library base path.
   * @returns {Promise<object>} Promise resolving with the prepared runtime.
   */
  prepareMathJaxRuntime(mathjax, libraryPath) {
    return Promise.resolve(mathjax.startup.promise).then(() => {
      if (!mathjax.loader || typeof mathjax.loader.load !== 'function') {
        return mathjax;
      }

      if (mathjax.version === MATHJAX_VERSION) {
        mathjax.config = applyLocalAssets(mathjax.config || {}, libraryPath);
      }

      return mathjax.loader.load('[tex]/mhchem').then(() => mathjax);
    });
  }

  /**
   * Start mutation observer.
   */
  startMutationObserver() {
    if (!this.container) {
      return;
    }

    this.observer = new MutationObserver((mutations) => {
      // Filter out elements that have nothing to do with the inner HTML.
      // TODO: There is probably a more efficient way of filtering out only
      // the relevant elements. E.g. Sometime we are actually processing the
      // <span> elements added as part of the MathJax formula here...
      mutations.forEach((mutation) => {
        if (
          mutation.target.textContent.match(/(?:\$|\\\(|\\\[|\\begin\{.*?})/) &&
          !isInsideCKEditor(mutation.target)
        ) {
          this.update(mutation.target);
        }
      });
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  /**
   * Update the DOM by MathJax.
   */
  update(target) {
    if (!this.updating) {
      this.elementsToUpdate = [];

      this.updating = setTimeout(() => {
        try {
          this.mathjax.typesetClear(this.elementsToUpdate);
          this.mathjax.typesetPromise(this.elementsToUpdate)
            .then(() => this.updateDone())
            .catch((error) => {
              this.updating = false;
              console.error('Typeset failed.', error);
            });
        }
        catch (err) {
          this.updating = false;
          console.error('Typeset failed.', err);
        }
      }, 40);
    }

    // Note that duplicate element trees in the processing queue can lead to strange errors!
    if (this.elementsToUpdate.indexOf(target) === -1 && // No duplicates
        !hasAncestor(target, this.elementsToUpdate)) { // No children of existing elements

      // Ensure none of the existing elements are children of the new target
      for (let i = 0; i < this.elementsToUpdate.length; i++) {
        if (hasAncestor(this.elementsToUpdate[i], [target])) {
          this.elementsToUpdate.splice(i, 1); // Remove element as it exists in the new target's sub elements
          i--;
        }
      }

      // Add target for Mathjax processing
      this.elementsToUpdate.push(target);
    }
  }

  /**
   * Update the DOM by MathJax.
   */
  updateDone() {
    this.updating = false;

    for (let i = 0; i < this.elementsToUpdate.length; i++) {
      if (
        this.elementsToUpdate[i].querySelector('.MathJax, .MathJax_Display') !== null
      ) {
        // We have math, resize the content!
        try {
          H5P.instances[0].trigger('resize');
        }
        catch (e) {
          // Do nothing if it fails
        }

        break;
      }
    }
  }

  /**
   * Extend an array just like jQuery's extend.
   *
   * @return {Object} Merged objects.
   */
  extend() {
    for (let i = 1; i < arguments.length; i++) {
      for (const key in arguments[i]) {
        if (arguments[i].hasOwnProperty(key)) {
          if (
            typeof arguments[0][key] === 'object' &&
            typeof arguments[i][key] === 'object'
          ) {
            this.extend(arguments[0][key], arguments[i][key]);
          }
          else {
            arguments[0][key] = arguments[i][key];
          }
        }
      }
    }

    return arguments[0];
  }
}

/**
 * Determine if any of the ancestors are present for the given element.
 *
 * @param {*} element
 * @param {*} ancestor
 * @returns {Boolean}
 */
const hasAncestor = (element, potentialAncestors) => {
  if (element.parentElement === null) {
    return false;
  }

  if (potentialAncestors.indexOf(element.parentElement) !== -1) {
      return true; // This element has one of the ancestors as a parent.
  }
  // Recursion (check grand-parent)
  return hasAncestor(element.parentElement, potentialAncestors);
};

/**
 * Determine if the element is a descendant of CKEditor.
 *
 * @param {*} element
 * @returns {Boolean}
 */
const isInsideCKEditor = (element) => {
  const parent = element.parentElement;

  if (parent === null) {
    return false;
  }

  if (parent.classList.contains('ck')) {
    return true;
  }

  return isInsideCKEditor(parent);
};


export default MathDisplay;