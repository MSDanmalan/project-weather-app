const fs = require('fs');
const path = require('path');
const webpack = require('webpack');

const root = __dirname;
const sourceRoot = path.join(root, 'src');
const imageRoot = path.join(sourceRoot, 'assets/images');
const imageExtensions = /\.(?:avif|gif|jpe?g|png|svg|webp)$/iu;

function addImageAsset(reference, basePath, assets) {
  const cleanReference = reference.split(/[?#]/u, 1)[0];
  if (!imageExtensions.test(cleanReference) || /^(?:[a-z]+:|\/|#)/iu.test(cleanReference)) return null;

  const filePath = path.resolve(path.dirname(basePath), decodeURIComponent(cleanReference));
  const relativeToSource = path.relative(sourceRoot, filePath);
  if (relativeToSource.startsWith('..') || path.isAbsolute(relativeToSource) || !fs.existsSync(filePath)) return null;

  const relativeToImages = path.relative(imageRoot, filePath);
  const outputPath = relativeToImages.startsWith('..') || path.isAbsolute(relativeToImages)
    ? path.posix.join('assets', relativeToSource.split(path.sep).join('/'))
    : path.posix.join('images', relativeToImages.split(path.sep).join('/'));
  assets.set(outputPath, filePath);
  return `./${outputPath}`;
}

function inlineCssImports(filePath, assets) {
  let source = fs.readFileSync(filePath, 'utf8');
  source = source.replace(/@import\s+["']([^"']+)["'];\s*/gu, (_, importPath) => (
    inlineCssImports(path.resolve(path.dirname(filePath), importPath), assets)
  ));
  return source.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/giu, (declaration, quote, reference) => {
    const emittedPath = addImageAsset(reference.trim(), filePath, assets);
    return emittedPath ? `url("${emittedPath}")` : declaration;
  });
}

function rewriteHtmlImageReferences(html, assets) {
  return html.replace(/(\b(?:src|poster|href)\s*=\s*)(["'])([^"']+)\2/giu, (attribute, prefix, quote, reference) => {
    const emittedPath = addImageAsset(reference, path.join(sourceRoot, 'index.html'), assets);
    return emittedPath ? `${prefix}${quote}${emittedPath}${quote}` : attribute;
  });
}

class StaticSiteAssetsPlugin {
  apply(compiler) {
    compiler.hooks.thisCompilation.tap('StaticSiteAssetsPlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        // Emit after minimizers so HTML and CSS are preserved byte-for-byte from source.
        { name: 'StaticSiteAssetsPlugin', stage: webpack.Compilation.PROCESS_ASSETS_STAGE_REPORT },
        () => {
          const { RawSource } = webpack.sources;
          const referencedImages = new Map();
          const htmlPath = path.join(sourceRoot, 'index.html');
          const html = rewriteHtmlImageReferences(fs.readFileSync(htmlPath, 'utf8'), referencedImages);
          const css = inlineCssImports(path.join(sourceRoot, 'styles/base.css'), referencedImages);
          compilation.emitAsset('index.html', new RawSource(html));
          compilation.emitAsset('styles.css', new RawSource(css));
          referencedImages.forEach((filePath, outputPath) => {
            if (!compilation.getAsset(outputPath)) {
              compilation.emitAsset(outputPath, new RawSource(fs.readFileSync(filePath)));
            }
          });
        },
      );
    });
  }
}

module.exports = (env = {}, argv = {}) => {
  const mode = argv.mode || (env.production ? 'production' : 'development');
  const production = mode === 'production';
  return {
    mode,
    entry: './src/index.js',
    output: {
      filename: 'main.js',
      path: path.resolve(root, 'dist'),
      publicPath: './',
      clean: true,
    },
    // Keep hand-authored HTML and CSS intact; the app bundle remains compact enough here.
    optimization: { minimize: false },
    devtool: production ? false : 'source-map',
    devServer: { static: './dist', port: 8080 },
    module: {
      rules: [{
        test: imageExtensions,
        type: 'asset/resource',
        generator: { filename: 'images/[name][ext]' },
      }],
    },
    plugins: [new StaticSiteAssetsPlugin()],
  };
};
