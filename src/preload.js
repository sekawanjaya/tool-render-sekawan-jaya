const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sj', {
  pickFolder: (kinds) => ipcRenderer.invoke('pick-folder', kinds),
  pickOutputDir: () => ipcRenderer.invoke('pick-output-dir'),
  saveFile: (name) => ipcRenderer.invoke('save-file', name),
  writeFile: (p, b64) => ipcRenderer.invoke('write-file', p, b64),
  writeFileBytes: (p, bytes) => ipcRenderer.invoke('write-file-bytes', p, bytes),
  fileExists: (p) => ipcRenderer.invoke('file-exists', p),
  fileSize: (p) => ipcRenderer.invoke('file-size', p),
  moveUsedFiles: (items) => ipcRenderer.invoke('move-used-files', items),
  renderAwake: (on) => ipcRenderer.invoke('render-awake', on),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  pickFile: (exts) => ipcRenderer.invoke('pick-file', exts),
  ffmpegInfo: () => ipcRenderer.invoke('ffmpeg-info'),
  renderStart: (args) => ipcRenderer.invoke('render-start', args),
  renderPause: (jobId, pause) => ipcRenderer.invoke('render-pause', jobId, pause),
  renderCancel: (jobId) => ipcRenderer.invoke('render-cancel', jobId),
  openFolder: (dir) => ipcRenderer.invoke('open-folder', dir),
  shutdownPc: () => ipcRenderer.invoke('shutdown-pc'),
  reverseProxy: (p) => ipcRenderer.invoke('reverse-proxy', p),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  prepareUpdate: (asset) => ipcRenderer.invoke('prepare-update', asset),
  installPreparedUpdate: (id) => ipcRenderer.invoke('install-prepared-update', id),
  appVersion: () => ipcRenderer.invoke('app-version'),
  applyUpdate: (asset) => ipcRenderer.invoke('apply-update', asset),
  applyUpdateFile: () => ipcRenderer.invoke('apply-update-file'),
  restartApp: () => ipcRenderer.invoke('restart-app'),
  onUpdateProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('update-progress', listener);
    return () => ipcRenderer.removeListener('update-progress', listener);
  },
  onRenderProgress: (cb) => {
    const listener = (_e, p) => cb(p);
    ipcRenderer.on('render-progress', listener);
    return () => ipcRenderer.removeListener('render-progress', listener);
  },
});
