<script>
  import {onDestroy} from 'svelte';
  import {warmTextures, pauseWarmTextures} from '../packager/gpu-textures';
  import {_} from '../locales/';
  import {slide, fade} from 'svelte/transition';
  import Section from './Section.svelte';
  import Button from '../p4/Button.svelte';
  import ImageInput from './ImageInput.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import Downloads from './Downloads.svelte';
  import writablePersistentStore from './persistent-store';
  import fileStore from './file-store';
  import {progress, currentTask, error} from './stores';
  import Preview from './preview';
  import deepClone from './deep-clone';
  import Packager from '../packager/web/export';
  import Task from './task';
  import downloadURL from './download-url';
  import {recursivelySerializeBlobs, recursivelyDeserializeBlobs} from './blob-serializer';
  import {readAsText} from '../common/readers';
  import merge from './merge';
  import DropArea from './DropArea.svelte';
  import {APP_NAME} from '../packager/brand';

  export let projectData;
  export let title;

  // PenguinMod Desktop (Section 68): the packaged project always runs with the settings stored in
  // it (its VM applies them when it loads), so the packager has no switches for them. Only the
  // stage size is copied here (the Windows app's window size depends on it); turbo mode starts as
  // the project has it and can still be changed.
  const readProjectSettings = () => {
    const magic = ' // _twconfig_';
    for (const text of projectData.project.analysis.stageComments) {
      const line = text.split('\n').find((i) => i.endsWith(magic));
      if (line) {
        const json = line.slice(0, -magic.length);
        const number = (key) => {
          const match = json.match(new RegExp(`"${key}":\\s*([0-9.]+)`));
          return match ? +match[1] : 0;
        };
        return {
          width: number('width'),
          height: number('height'),
          turbo: /"turbo":\s*true/.test(json)
        };
      }
    }
    return {width: 0, height: 0, turbo: false};
  };
  const projectSettings = readProjectSettings();

  const defaultOptions = Packager.DEFAULT_OPTIONS();
  const projectStageWidth = projectSettings.width || defaultOptions.stageWidth;
  const projectStageHeight = projectSettings.height || defaultOptions.stageHeight;
  defaultOptions.turbo = projectSettings.turbo;
  defaultOptions.projectId = projectData.projectId || `p4-${projectData.uniqueId}`;
  defaultOptions.app.packageName = Packager.getDefaultPackageNameFromFileName(projectData.title);
  defaultOptions.app.windowTitle = Packager.getWindowTitleFromFileName(projectData.title);
  const options = writablePersistentStore(`PackagerOptions.${projectData.uniqueId}`, defaultOptions);

  // section 359: with "Compress large images" on, the images are compressed in the background from the moment
  // the packager has the project, so Package finds most of them done. Restarted (after a second of quiet) when
  // an option that changes their pixels changes; stopped when the option is turned off or this project is left.
  // It only starts new images while this window has the focus.
  let warmTimer = null;
  const scheduleWarm = (on, stageWidth, stageHeight, backdropBake) => {
    clearTimeout(warmTimer);
    const project = projectData.project;
    const usable = on && project && (project.type === 'sb3' || project.type === 'pm');
    warmTimer = setTimeout(() => {
      warmTextures(usable ? project.arrayBuffer : null, {stageWidth, stageHeight, backdropBake});
    }, usable ? 1000 : 0);
  };
  $: scheduleWarm($options.gpuTextures, $options.stageWidth, $options.stageHeight, $options.backdropBake);
  const warmFocus = () => pauseWarmTextures(false);
  const warmBlur = () => pauseWarmTextures(true);
  window.addEventListener('focus', warmFocus);
  window.addEventListener('blur', warmBlur);
  pauseWarmTextures(!document.hasFocus());
  onDestroy(() => {
    clearTimeout(warmTimer);
    window.removeEventListener('focus', warmFocus);
    window.removeEventListener('blur', warmBlur);
    warmTextures(null);
  });

  // Remembered or imported options may hold values for the removed runtime options: they always
  // become the defaults, and the stage size always becomes the project's (Section 68).
  const FIXED_RUNTIME_OPTIONS = ['framerate', 'interpolation', 'maxClones', 'fencing', 'miscLimits', 'dangerousOptimizations', 'resizeMode', 'username'];
  $: if (
    $options.stageWidth !== projectStageWidth ||
    $options.stageHeight !== projectStageHeight ||
    FIXED_RUNTIME_OPTIONS.some((key) => $options[key] !== defaultOptions[key])
  ) {
    for (const key of FIXED_RUNTIME_OPTIONS) {
      $options[key] = defaultOptions[key];
    }
    $options.stageWidth = projectStageWidth;
    $options.stageHeight = projectStageHeight;
  }

  let result = null;
  let previewer = null;
  const resetResult = () => {
    previewer = null;
    if (result) {
      URL.revokeObjectURL(result.url);
    }
    result = null;
  }
  $: if (previewer) {
    previewer.setProgress($progress.progress, $progress.text);
  }
  $: $options, resetResult(), currentTask.abort();

  const icon = fileStore.writableFileStore(`PackagerOptions.icon.${projectData.uniqueId}`);
  $: $options.app.icon = $icon;

  const customCursorIcon = fileStore.writableFileStore(`PackagerOptions.customCursorIcon.${projectData.uniqueId}`);
  $: $options.cursor.custom = $customCursorIcon;

  const loadingScreenImage = fileStore.writableFileStore(`PackagerOptions.loadingScreenImage.${projectData.uniqueId}`);
  $: $options.loadingScreen.image = $loadingScreenImage;

  $: title = $options.app.windowTitle;

  const setOptions = (newOptions) => {
    $options = newOptions;
    $icon = $options.app.icon;
    $customCursorIcon = $options.cursor.custom;
    $loadingScreenImage = $options.loadingScreen.image;
  };

  // PenguinMod Desktop (Section 27): only these targets are offered. A project's remembered or
  // imported options may name one of the removed ones; it becomes plain HTML.
  const OFFERED_TARGETS = ['html', 'zip', 'zip-one-asset', 'electron-win64'];
  $: if (!OFFERED_TARGETS.includes($options.target)) $options.target = 'html';

  const otherEnvironmentsInitiallyOpen = $options.target === 'zip-one-asset';

  const advancedOptionsInitiallyOpen = (
    $options.compiler.enabled !== defaultOptions.compiler.enabled ||
    $options.compiler.warpTimer !== defaultOptions.compiler.warpTimer ||
    $options.custom.css !== '' ||
    $options.custom.js !== '' ||
    $options.projectId !== defaultOptions.projectId ||
    $options.packagedRuntime !== defaultOptions.packagedRuntime ||
    $options.maxTextureDimension !== defaultOptions.maxTextureDimension ||
    $options.backdropBake !== defaultOptions.backdropBake ||
    $options.gpuTextures !== defaultOptions.gpuTextures
  );

  const automaticallyCenterCursor = () => {
    const icon = $customCursorIcon;
    const url = URL.createObjectURL(icon)
    const image = new Image();
    const cleanup = () => {
      image.onerror = null;
      image.onload = null;
      URL.revokeObjectURL(url);
    };
    image.onload = () => {
      $options.cursor.center.x = Math.round(image.width / 2);
      $options.cursor.center.y = Math.round(image.height / 2);
      cleanup();
    };
    image.onerror = () => {
      cleanup();
      $error = new Error('Image could not be loaded');
      throw $error;
    };
    image.src = url;
  };

  const runPackager = async (task, options) => {
    const packager = new Packager();
    packager.options = options;
    packager.project = projectData.project;

    task.addEventListener('abort', () => {
      packager.abort();
    });

    task.setProgressText($_('progress.loadingScripts'));

    packager.addEventListener('fetch-speech', ({detail}) => {
      task.setProgressText('Adding speech files');
      task.setProgress(detail.progress);
    });
    packager.addEventListener('large-asset-fetch', ({detail}) => {
      let thing;
      if (detail.asset.startsWith('nwjs-')) {
        thing = 'NW.js';
      } else if (detail.asset.startsWith('electron-')) {
        thing = 'Electron';
      } else if (detail.asset === 'webview-mac') {
        thing = 'WKWebView';
      }
      if (thing) {
        task.setProgressText($_('progress.loadingLargeAsset').replace('{thing}', thing));
      }
      task.setProgress(detail.progress);
    });
    packager.addEventListener('gpu-textures', ({detail}) => {
      task.setProgressText($_('progress.gpuTextures').replace('{complete}', detail.done).replace('{total}', detail.total));
      task.setProgress(detail.total ? detail.done / detail.total : 1);
    });
    packager.addEventListener('zip-progress', ({detail}) => {
      task.setProgressText($_('progress.compressingProject'));
      task.setProgress(detail.progress);
    });

    const result = await packager.package();
    result.blob = new Blob([result.data], {
      type: result.type
    });
    result.url = URL.createObjectURL(result.blob);
    return result;
  };

  const pack = async () => {
    resetResult();
    const task = new Task();
    result = await task.do(runPackager(task, deepClone($options)));
    task.done();
    downloadURL(result.filename, result.url);
  };

  const preview = async () => {
    resetResult();
    previewer = new Preview();
    const task = new Task();
    const optionsClone = deepClone($options);
    optionsClone.target = 'html';
    try {
      result = await task.do(runPackager(task, optionsClone));
      task.done();
      previewer.setContent(result.blob);
    } catch (e) {
      previewer.close();
    }
  };

  const resetOptions = (properties) => {
    for (const key of properties) {
      let current = $options;
      let defaults = defaultOptions;
      const parts = key.split('.');
      const lastPart = parts.pop();
      for (const i of parts) {
        current = current[i];
        defaults = defaults[i];
      }
      current[lastPart] = deepClone(defaults[lastPart]);
    }
    $options = $options;
  };

  const resetAll = () => {
    if (confirm($_('reset.confirmAll'))) {
      resetOptions(Object.keys($options));
      $icon = null;
      $customCursorIcon = null;
      $loadingScreenImage = null;
    }
  };

  const exportOptions = async () => {
    const exported = await recursivelySerializeBlobs($options);
    const blob = new Blob([JSON.stringify(exported)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const formattedAppName = APP_NAME
      .replace(/[^a-z0-9 ]/gi, '')
      .replace(/ /g, '-')
      .toLowerCase();
    downloadURL(`${formattedAppName}-settings.json`, url);
    URL.revokeObjectURL(url);
  };
    
  const importOptions = async () => {
    const input = document.createElement("input");
    input.type = 'file';
    input.accept = '.json';
    input.addEventListener('change', (e) => {
      importOptionsFromDataTransfer(e.target);
    });
    document.body.appendChild(input);
    input.click();
    input.remove();
  };

  const importOptionsFromDataTransfer = async (dataTransfer) => {
    const file = dataTransfer.files[0];
    if (!file) {
      // Should never happen.
      return;
    }
    try {
      const text = await readAsText(file);
      const parsed = JSON.parse(text);
      const deserialized = recursivelyDeserializeBlobs(parsed);
      const copiedDefaultOptions = deepClone(defaultOptions);
      const mergedWithDefaults = merge(deserialized, copiedDefaultOptions);

      const isUnsafe = Packager.usesUnsafeOptions(mergedWithDefaults);
      if (!isUnsafe || confirm($_('options.confirmImportUnsafe'))) {
        setOptions(mergedWithDefaults);
      }
    } catch (e) {
      $error = e;
    }
  };

  onDestroy(() => {
    if (result) {
      URL.revokeObjectURL(result.url);
    }
  });
</script>

<style>
  .option {
    display: block;
    margin: 4px 0;
  }
  .group {
    margin: 12px 0;
  }
  p {
    margin: 8px 0;
  }
  .group:last-child, .option:last-child, p:last-child {
    margin-bottom: 0;
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    min-width: 100%;
    height: 150px;
  }
  input[type="text"] {
    width: 200px;
  }
  input[type="text"].shorter {
    width: 150px;
  }
  input[type="number"] {
    width: 50px;
  }
  input:invalid {
    outline: 2px solid red;
  }
  .warning {
    font-weight: bold;
    background: yellow;
    color: black;
    padding: 10px;
    border-radius: 10px;
  }
  .buttons {
    display: flex;
  }
  .button {
    margin-right: 4px;
  }
  .side-buttons {
    display: flex;
    margin-left: auto;
  }
</style>

<Section
  accent="#FFAB19"
  reset={() => {
    resetOptions([
      'turbo',
      'closeWhenStopped',
      'askBeforeClosing',
      'protectProject'
    ]);
  }}
>
  <div>
    <h2>{$_('options.runtimeOptions')}</h2>

    <!-- PenguinMod Desktop (Section 68): only these; everything else comes from the project. -->
    <label class="option">
      <input type="checkbox" bind:checked={$options.turbo}>
      {$_('options.turbo')}
    </label>
    <label class="option">
      <input type="checkbox" bind:checked={$options.closeWhenStopped}>
      {$_('options.closeWhenStopped')}
    </label>
    <label class="option">
      <input type="checkbox" bind:checked={$options.askBeforeClosing}>
      {$_('options.askBeforeClosing')}
    </label>
    <!-- section 399: the download carries the project scrambled -->
    <label class="option">
      <input type="checkbox" bind:checked={$options.protectProject}>
      {$_('options.protectProject')}
    </label>
  </div>
</Section>

<Section
  accent="#9966FF"
  reset={() => {
    $icon = null;
    $loadingScreenImage = null;
    resetOptions([
      'app.windowTitle',
      'loadingScreen',
      'autoplay',
      'controls',
      'appearance',
      'monitors',
    ]);
  }}
>
  <div>
    <h2>{$_('options.playerOptions')}</h2>

    <label class="option">
      {$_('options.pageTitle')}
      <input type="text" bind:value={$options.app.windowTitle}>
    </label>
    <div class="option">
      {$_('options.icon')}
      <ImageInput bind:file={$icon} previewSizes={[[64, 64], [32, 32], [16, 16]]} />
    </div>

    <h3>{$_('options.loadingScreen')}</h3>
    <label class="option">
      <input type="checkbox" bind:checked={$options.loadingScreen.progressBar}>
      {$_('options.showProgressBar')}
    </label>
    <label class="option">
      {$_('options.loadingScreenText')}
      <input type="text" bind:value={$options.loadingScreen.text} placeholder={$_('options.loadingScreenTextPlaceholder')}>
    </label>
    <div class="option">
      {$_('options.loadingScreenImage')}
      <!-- Display preview at image's native size -->
      <ImageInput bind:file={$loadingScreenImage} previewSizes={[['', '']]} />
    </div>
    {#if $loadingScreenImage}
      <label class="option">
        <input type="radio" name="loading-screen-mode" value="normal" bind:group={$options.loadingScreen.imageMode}>
        {$_('options.sizeNormal')}
      </label>
      <label class="option">
        <input type="radio" name="loading-screen-mode" value="stretch" bind:group={$options.loadingScreen.imageMode}>
        {$_('options.sizeStretch')}
      </label>
    {/if}

    <h3>{$_('options.controls')}</h3>
    <div class="group">
      <label class="option">
        <input type="checkbox" bind:checked={$options.autoplay}>
        {$_('options.autoplay')}
      </label>
      {#if $options.autoplay}
        {$_('options.autoplayHint')}
      {/if}
    </div>
    <label class="option">
      <input type="checkbox" bind:checked={$options.controls.greenFlag.enabled}>
      {$_('options.showFlag')}
    </label>
    <label class="option">
      <input type="checkbox" bind:checked={$options.controls.stopAll.enabled}>
      {$_('options.showStop')}
    </label>
    <label class="option">
      <input type="checkbox" bind:checked={$options.controls.pause.enabled}>
      {$_('options.showPause')}
    </label>
    <label class="option">
      <input type="checkbox" bind:checked={$options.controls.fullscreen.enabled}>
      {$_('options.showFullscreen')}
    </label>
    <p>{$_('options.controlsHelp')}</p>

    <h3>{$_('options.colors')}</h3>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <ColorPicker bind:value={$options.appearance.background} />
      {$_('options.backgroundColor')}
    </label>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <ColorPicker bind:value={$options.appearance.foreground} />
      {$_('options.foregroundColor')}
    </label>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <ColorPicker bind:value={$options.appearance.accent} />
      {$_('options.accentColor')}
    </label>

    <h3>{$_('options.monitors')}</h3>
    <label class="option">
      <input type="checkbox" bind:checked={$options.monitors.editableLists}>
      {$_('options.editableLists')}
    </label>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <ColorPicker bind:value={$options.monitors.variableColor} />
      {$_('options.variableColor')}
    </label>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <ColorPicker bind:value={$options.monitors.listColor} />
      {$_('options.listColor')}
    </label>
    
    <h3>Permissions</h3>
    <!-- svelte-ignore a11y-label-has-associated-control -->
    <label class="option">
      <input type="checkbox" bind:checked={$options.penguinmod.permissionManager.unsandboxedJavascript}>
      Remove sandbox on the JavaScript Extension
    </label>
    <p>For security, the JavaScript blocks in the JavaScript extensions are sandboxed to limit the things they can access.</p>
    <p class="warning">
      Removing the sandbox on projects not owned by you can allow them to delete your settings, phish for passwords or do other bad stuff. Only remove the sandbox on projects you own.
    </p>
  </div>
</Section>

<Section
  accent="#4CBFE6"
  reset={() => {
    $customCursorIcon = null;
    resetOptions([
      'cursor',
      'chunks',
    ]);
  }}
>
  <div>
    <h2>{$_('options.interaction')}</h2>
    <div class="group">
      <label class="option">
        <input type="radio" name="cursor-type" bind:group={$options.cursor.type} value="auto">
        {$_('options.normalCursor')}
      </label>
      <label class="option">
        <input type="radio" name="cursor-type" bind:group={$options.cursor.type} value="none">
        {$_('options.noCursor')}
      </label>
      <label class="option">
        <input type="radio" name="cursor-type" bind:group={$options.cursor.type} value="custom">
        {$_('options.customCursor')}
      </label>
    </div>
    {#if $options.cursor.type === 'custom'}
      <div in:slide|self class="option">
        <ImageInput bind:file={$customCursorIcon} previewSizes={[[32, 32], [16, 16]]} />
        <p>{$_('options.cursorHelp')}</p>
        <label class="option">
          {$_('options.cursorCenter')}
          <!-- X: and Y: intentionally not translated -->
          X: <input type="number" min="0" bind:value={$options.cursor.center.x}>
          Y: <input type="number" min="0" bind:value={$options.cursor.center.y}>
          <button
            on:click={automaticallyCenterCursor}
            disabled={!$customCursorIcon}
          >
            {$_('options.automaticallyCenter')}
          </button>
        </label>
      </div>
    {/if}

    <div class="group">
      <label class="option">
        <input type="checkbox" bind:checked={$options.chunks.pointerlock}>
        {$_('options.pointerlock')}
      </label>
      <!-- PenguinMod Desktop: no help links (turbowarp.org pages, refused by the app). -->
    </div>

    <div class="group">
      <label class="option">
        <input type="checkbox" bind:checked={$options.chunks.gamepad}>
        {$_('options.gamepad')}
      </label>
    </div>
  </div>
</Section>

<!-- PenguinMod Desktop (Section 30): no "Cloud Variables" section (packaged projects have no cloud
     variables: they work like normal variables). -->

<Section
  accent="#FF6680"
  reset={() => {
    resetOptions([
      'compiler',
      'custom',
      'projectId',
      'maxTextureDimension'
    ]);
  }}
>
  <div>
    <h2>{$_('options.advancedOptions')}</h2>
    <details open={advancedOptionsInitiallyOpen}>
      <summary>{$_('options.advancedSummary')}</summary>

      <div class="option" style="display:none">
        <label>
          <input type="checkbox" bind:checked={$options.compiler.enabled}>
          {$_('options.enableCompiler')}
        </label>
      </div>
      <div class="option">
        <label>
          <input type="checkbox" bind:checked={$options.compiler.warpTimer}>
          {$_('options.warpTimer')}
        </label>
      </div>

      <label class="option">
        {$_('options.customCSS')}
        <textarea bind:value={$options.custom.css}></textarea>
      </label>
      <label class="option">
        {$_('options.customJS')}
        <textarea bind:value={$options.custom.js}></textarea>
      </label>

      <label class="option">
        {$_('options.projectId')}
        <input type="text" bind:value={$options.projectId}>
      </label>
      <p>{$_('options.projectIdHelp')}</p>

      <label class="option">
        <input type="checkbox" bind:checked={$options.packagedRuntime} />
        {$_('options.packagedRuntime')}
      </label>

      <label class="option">
        <input type="checkbox" checked={$options.maxTextureDimension !== defaultOptions.maxTextureDimension} on:change={(e) => {
          $options.maxTextureDimension = defaultOptions.maxTextureDimension * (e.target.checked ? 2 : 1);
        }} />
        {$_('options.maxTextureDimension')}
      </label>

      <!-- section 351: how sharp fitted bitmap backdrops are kept in the game -->
      <label class="option">
        {$_('options.backdropBake')}
        <select bind:value={$options.backdropBake}>
          <option value="4k">{$_('options.backdropBake4k')}</option>
          <option value="fhd">{$_('options.backdropBakeFhd')}</option>
          <option value="stage">{$_('options.backdropBakeStage')}</option>
        </select>
      </label>

      <!-- section 355: large photo-like images as KTX2, only where that is measurably invisible -->
      <label class="option">
        <input type="checkbox" bind:checked={$options.gpuTextures}>
        {$_('options.gpuTextures')}
      </label>

      <!-- svelte-ignore a11y-label-has-associated-control -->
      <label class="option">
          <input type="checkbox" bind:checked={$options.penguinmod.permissionManager.enabled}>
          Enable legacy permission manager
        </label>
        <p>
            The legacy permission manager was an old implementation of the current security manager.
            There is no need to enable it unless you have a very old project with the Permissions extension,
            or some strange extension checks whether it's disabled or not.
        </p>

      <p class="warning">
        The options below are very <b>experimental.</b> They can help reduce your Packaged Project’s file size
        by shortening code and removing unused parts. However they could cause errors during generation!
      </p>
      <label class="option">
        <input type="checkbox" bind:checked={$options.optimizeCode} />
        Optimize generated code
      </label>
      <label class="option">
        <input type="checkbox" bind:checked={$options.removeDefaultFonts} />
        Remove default fonts (Atkinson Hyperlegible, Lexend, OpenDyslexic)
      </label>
      </details>
  </div>
</Section>

<Section
  accent="#0FBD8C"
  reset={() => {
    resetOptions([
      'target'
    ])
  }}
>
  <div>
    <h2>{$_('options.environment')}</h2>

    <div class="group">
      <label class="option">
        <input type="radio" name="environment" bind:group={$options.target} value="html">
        {$_('options.html')}
      </label>
      <label class="option">
        <input type="radio" name="environment" bind:group={$options.target} value="zip">
        {$_('options.zip')}
      </label>
    </div>

    <!-- PenguinMod Desktop (Section 27): Windows 64-bit (Electron) is the only application target;
         the others needed downloads from TurboWarp's servers. -->
    <div class="group">
      <label class="option">
        <input type="radio" name="environment" bind:group={$options.target} value="electron-win64">
        {$_('options.application-win64').replace('{type}', 'Electron')}
      </label>
    </div>

    <!-- PenguinMod Desktop (Section 96): Text To Speech needs its speech files next to the game. -->
    {#if projectData.project.analysis.speech}
      {#if $options.target === 'html'}
        <p class="warning">Text To Speech cannot speak in a single HTML file: its speech files can only go into a zip or an application. Choose another environment.</p>
      {:else}
        <p>Text To Speech files are added for {projectData.project.analysis.speech.languages.join(', ')} and {projectData.project.analysis.speech.voices ? 'the voices ' + projectData.project.analysis.speech.voices.join(', ') : 'all voices'}{projectData.project.analysis.speech.supertonic ? ', plus the Supertonic 3 model (about 400 MB, OpenRAIL-M: its use restrictions apply to players, see speech/README.txt)' : ''} (about 160 MB, each further language about 145 MB, French about 375 MB).</p>
      {/if}
    {/if}
    <!-- PenguinMod Desktop (Section 112): Dictation needs its speech files next to the game too. -->
    {#if projectData.project.analysis.dictation}
      {#if $options.target === 'html'}
        <p class="warning">Dictation cannot recognize speech in a single HTML file: its speech files can only go into a zip or an application. Choose another environment.</p>
      {:else}
        <p>Dictation files are added: Moonshine (English speech recognition) and Silero VAD, about 85 MB with the speech engine (less when Text To Speech already adds it){projectData.project.analysis.dictation.whisper ? ', plus Whisper for the other languages (about 250 MB)' : ''}{projectData.project.analysis.dictation.parakeet ? ', plus Parakeet for high accuracy (about 670 MB, CC BY 4.0)' : ''}. The game uses the player's microphone only while a Dictation block listens.</p>
      {/if}
    {/if}

    <details open={otherEnvironmentsInitiallyOpen}>
      <summary>{$_('options.otherEnvironments')}</summary>
      <p>{$_('options.otherEnvironmentsHelp')}</p>
      <div class="group">
        <label class="option">
          <input type="radio" name="environment" bind:group={$options.target} value="zip-one-asset">
          {$_('options.zip-one-asset')}
        </label>
      </div>
    </details>
  </div>
</Section>

{#if $options.target !== 'html'}
  <div in:fade|local>
    <Section
      accent="#FF661A"
      reset={$options.target.startsWith('zip') ? null : () => {
        resetOptions([
          'app.packageName',
          'app.windowMode'
        ]);
      }}
    >
      <div>
        {#if $options.target.startsWith('zip')}
          <h2>Zip</h2>
          <p>The zip environment is intended to be used for publishing to a website. Other uses such as sending your project to a friend over a chat app or email should use "Plain HTML" instead as zip will not work.</p>
        {:else}
          <h2>{$_('options.applicationSettings')}</h2>
          <label class="option">
            {$_('options.packageName')}
            <input type="text" bind:value={$options.app.packageName} pattern="[\w \-]+" minlength="1">
          </label>
          <p>{$_('options.packageNameHelp')}</p>

          <label class="option">
            {$_('options.version')}
            <input type="text" bind:value={$options.app.version} pattern="\d+\.\d+\.\d+" minlength="1">
          </label>
          <p>{$_('options.versionHelp')}</p>

          {#if $options.target.includes('electron')}
            <div class="group">
              <label class="option">
                <input type="radio" name="app-window-mode" bind:group={$options.app.windowMode} value="window">
                {$_('options.startWindow')}
              </label>
              <label class="option">
                <input type="radio" name="app-window-mode" bind:group={$options.app.windowMode} value="maximize">
                {$_('options.startMaximized')}
              </label>
              <label class="option">
                <input type="radio" name="app-window-mode" bind:group={$options.app.windowMode} value="fullscreen">
                {$_('options.startFullscreen')}
              </label>
            </div>
          {/if}

          <div class="warning">
            <div>Creating native applications for specific platforms is discouraged. In most cases, Plain HTML or Zip will have numerous advantages:</div>
            <ul>
              <li>Can be run directly from a website on any platform, even phones</li>
              <li>Users are significantly less likely to be suspicious of a virus</li>
              <li>Significantly smaller file size</li>
              <li>Can still be downloaded locally and run offline</li>
            </ul>
            <div>If you don't truly need to make a self-contained application for each platform (we understand there are some cases where this is necessary), we recommend you don't.</div>
          </div>

          {#if $options.target.includes('win')}
            <div>
              <h2>Windows</h2>
              <p>All Windows applications generated by this site are unsigned, so users will see SmartScreen warnings when they try to run it for the first time. They can bypass these warnings by pressing "More info" then "Run anyways".</p>
              <!-- PenguinMod Desktop (Section 29): no TurboWarp Packager Extras (GitHub) hint. -->
            </div>
          {:else if $options.target.includes('mac')}
            <div>
              <h2>macOS</h2>
              <p>Due to Apple policy, packaging for their platforms is troublesome. You either have to:</p>
              <ul>
                <li>Instruct users to ignore scary Gatekeeper warnings by opening Finder > Navigating to the application > Right click > Open > Open. This website generates applications that require this workaround.</li>
                <li>Or pay Apple $100/year for a developer account to sign and notarize the app (very involved process; reach out in feedback for more information)</li>
              </ul>
            </div>
          {:else if $options.target.includes('linux')}
            <div>
              <h2>Linux</h2>
              <p>Linux support is still experimental.</p>
            </div>
          {/if}

          {#if $options.target.includes('electron')}
            <div>
              <h2>Electron</h2>
              <p>The Electron environment works by embedding a copy of Chromium (the open source part of Google Chrome) along with your project, which means the app will be very large.</p>

              {#if $options.target.includes('win')}
                {#if $options.target.includes('32')}
                  <p>Note: You have selected the 32-bit or 64-bit mode. This maximizes device compatibility but limits the amount of memory the app can use. If you encounter crashes, try going into "Other environments" and using the 64-bit only mode instead.</p>
                {/if}
              {:else if $options.target.includes('mac')}
                <p>On macOS, the app will run natively on both Intel Silicon and Apple Silicon Macs.</p>
              {:else if $options.target.includes('linux')}
                <p>On Linux, the application can be started by running <code>start.sh</code></p>
              {/if}
            </div>
          {:else if $options.target.includes('nwjs')}
            <div>
              <h2>NW.js</h2>
              <p class="warning">NW.js support is deprecated and may be removed in the future. Use the Electron environments instead. They're better in every way.</p>
              <p>The NW.js environment works by embedding a copy of Chromium (the open source part of Google Chrome) along with your project, which means the app will be very large.</p>
              <p>For further help and steps, see <a href="https://docs.nwjs.io/en/latest/For%20Users/Package%20and%20Distribute/#linux">NW.js Documentation</a>.</p>
              {#if $options.target.includes('mac')}
                <p>On macOS, the app will run using Rosetta on Apple Silicon Macs.</p>
              {/if}
            </div>
          {:else if $options.target.includes('webview-mac')}
            <div>
              <h2>WKWebView</h2>
              <p>WKWebView is the preferred way to package for macOS. It will be hundreds of MB smaller than the other macOS-specific environments and typically run the fastest.</p>
              <p>The app will run natively on both Intel and Apple silicon Macs running macOS 10.13 or later.</p>
              <p>Note that:</p>
              <ul>
                <li>Video sensing and loudness blocks will only work in macOS 12 or later.</li>
                <li>Pointer lock will not work.</li>
                <li>Extremely large projects might not work properly.</li>
              </ul>
              <p>Use the "Electron macOS Application" (inside Other environments) or "Plain HTML" environments instead if you encounter these issues.</p>
            </div>
          {/if}
        {/if}
      </div>
    </Section>
  </div>
{/if}

<Section>
  <DropArea on:drop={(e) => importOptionsFromDataTransfer(e.detail)}>
    <div class="buttons">
      <div class="button">
        <Button on:click={exportOptions} secondary text={$_('options.export')} />
      </div>
      <div class="button">
        <Button on:click={importOptions} secondary text={$_('options.import')} />
      </div>
      <div class="side-buttons">
        <Button on:click={resetAll} dangerous text={$_('options.resetAll')} />
      </div>
    </div>
  </DropArea>
</Section>

<Section>
  <div class="buttons">
    <div class="button">
      <Button on:click={pack} text={$_('options.package')} />
    </div>
    <div clas="button">
      <Button on:click={preview} secondary text={$_('options.preview')} />
    </div>
  </div>
</Section>

{#if result}
  <Downloads
    name={result ? result.filename : null}
    url={result ? result.url : null}
    blob={result ? result.blob : null}
  />
{:else if !$progress.visible}
  <Section caption>
    <p>{$_('options.downloadsWillAppearHere')}</p>
  </Section>
{/if}
