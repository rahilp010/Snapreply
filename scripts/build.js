// scripts/build.js
import { build, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import postcss from 'postcss';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isFirefox = process.argv.includes('--firefox');
const distDir = path.resolve(rootDir, isFirefox ? 'dist-firefox' : 'dist');

async function buildAll() {
  console.log(`🚀 Starting SnapReply ${isFirefox ? 'Firefox' : 'Chrome'} Extension Build...`);

  const env = loadEnv('production', rootDir, 'VITE_');
  const envDefines = {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''),
    'import.meta.env.VITE_STORAGE_SECRET': JSON.stringify(env.VITE_STORAGE_SECRET || process.env.VITE_STORAGE_SECRET || ''),
    'import.meta.env.VITE_PROXY_URL': JSON.stringify(env.VITE_PROXY_URL || process.env.VITE_PROXY_URL || ''),
    'import.meta.env.VITE_PAYLOAD_SECRET': JSON.stringify(env.VITE_PAYLOAD_SECRET || process.env.VITE_PAYLOAD_SECRET || ''),
  };

  // Ensure clean dist directory
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
  fs.mkdirSync(distDir, { recursive: true });

  // 1. Build Extension HTML Pages (Popup, Options, Onboarding)
  console.log('📦 Building Extension Pages (Popup, Options, Onboarding)...');
  await build({
    root: rootDir,
    plugins: [react()],
    base: '',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env': '{}',
      ...envDefines,
    },
    esbuild: {
      drop: ['debugger'],
    },
    build: {
      outDir: distDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: {
          popup: path.resolve(rootDir, 'src/popup/index.html'),
          options: path.resolve(rootDir, 'src/options/index.html'),
          onboarding: path.resolve(rootDir, 'src/onboarding/index.html'),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
        },
      },
    },
  });

  // Move built html pages to expected paths and fix relative asset paths:
  // From dist/src/{page}/index.html -> dist/{page}/index.html
  // and replace ../../assets with ../assets
  const pageDirs = ['popup', 'options', 'onboarding'];
  for (const page of pageDirs) {
    const srcPagePath = path.resolve(distDir, 'src', page, 'index.html');
    const destDir = path.resolve(distDir, page);
    const destPagePath = path.resolve(destDir, 'index.html');

    if (fs.existsSync(srcPagePath)) {
      if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });
      let html = fs.readFileSync(srcPagePath, 'utf8');
      html = html.replace(/\.\.\/\.\.\/assets/g, '../assets');
      fs.writeFileSync(destPagePath, html);
    }
  }

  // Clean up dist/src
  const distSrc = path.resolve(distDir, 'src');
  if (fs.existsSync(distSrc)) {
    fs.rmSync(distSrc, { recursive: true, force: true });
  }

  // 2. Build Background Service Worker (ES module)
  console.log('⚙️ Building Background Service Worker...');
  await build({
    root: rootDir,
    publicDir: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env': '{}',
      ...envDefines,
    },
    esbuild: {
      drop: ['debugger'],
    },
    build: {
      outDir: path.resolve(distDir, 'background'),
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: path.resolve(rootDir, 'src/background/service-worker.ts'),
        formats: ['es'],
        fileName: () => 'service-worker.js',
      },
      rollupOptions: {
        output: {
          entryFileNames: 'service-worker.js',
        },
      },
    },
  });

  // 3. Build Content Script (IIFE for isolated execution in webpage)
  console.log('🌐 Building Content Script...');
  await build({
    root: rootDir,
    publicDir: false,
    plugins: [react()],
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
      'process.env': '{}',
      'global': 'window',
      ...envDefines,
    },
    esbuild: {
      drop: ['debugger'],
    },
    build: {
      outDir: path.resolve(distDir, 'content'),
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      lib: {
        entry: path.resolve(rootDir, 'src/content/content.ts'),
        name: 'SnapReplyContent',
        formats: ['iife'],
        fileName: () => 'content.js',
      },
      rollupOptions: {
        output: {
          entryFileNames: 'content.js',
          extend: true,
        },
      },
    },
  });

  // 4. Compile Content Script Stylesheet (for Shadow DOM / injection)
  console.log('🎨 Compiling Content Script Stylesheet...');
  const contentCssInputPath = path.resolve(rootDir, 'src/content/content.css');
  const contentCssOutputPath = path.resolve(distDir, 'content/content.css');

  if (fs.existsSync(contentCssInputPath)) {
    const cssContent = fs.readFileSync(contentCssInputPath, 'utf8');
    const result = await postcss([
      tailwindcss(path.resolve(rootDir, 'tailwind.config.js')),
      autoprefixer,
    ]).process(cssContent, { from: contentCssInputPath, to: contentCssOutputPath });

    fs.mkdirSync(path.dirname(contentCssOutputPath), { recursive: true });
    fs.writeFileSync(contentCssOutputPath, result.css);
  }

  // 5. Copy manifest.json & public/icons to dist
  console.log('📋 Copying Manifest and Assets...');
  const manifestSrcPath = path.resolve(rootDir, 'public/manifest.json');
  const manifestDistPath = path.resolve(distDir, 'manifest.json');

  if (isFirefox) {
    const manifest = JSON.parse(fs.readFileSync(manifestSrcPath, 'utf8'));
    // Firefox MV3 uses background.scripts instead of background.service_worker
    manifest.background = {
      scripts: ['background/service-worker.js'],
      type: 'module',
    };
    // Firefox MV3 requires an explicit add-on ID and data_collection_permissions in browser_specific_settings.gecko
    manifest.browser_specific_settings = {
      gecko: {
        id: 'snapreply@snapreply.app',
        strict_min_version: '140.0',
        data_collection_permissions: {
          required: ['authenticationInfo', 'personalCommunications'],
        },
      },
      gecko_android: {
        strict_min_version: '142.0',
      },
    };
    fs.writeFileSync(manifestDistPath, JSON.stringify(manifest, null, 2));
  } else {
    fs.copyFileSync(manifestSrcPath, manifestDistPath);
  }

  const iconsSrcDir = path.resolve(rootDir, 'public/icons');
  const iconsDistDir = path.resolve(distDir, 'icons');
  if (fs.existsSync(iconsSrcDir)) {
    if (!fs.existsSync(iconsDistDir)) fs.mkdirSync(iconsDistDir, { recursive: true });
    for (const file of fs.readdirSync(iconsSrcDir)) {
      fs.copyFileSync(path.join(iconsSrcDir, file), path.join(iconsDistDir, file));
    }
  }

  console.log(`✅ SnapReply ${isFirefox ? 'Firefox' : 'Chrome'} Extension build complete! Built in \`${isFirefox ? 'dist-firefox' : 'dist'}/\`.`);
}

buildAll().catch((err) => {
  console.error('❌ Build failed:', err);
  process.exit(1);
});
