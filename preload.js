'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const EVENTS = ['term:data', 'term:status', 'term:closed', 'sftp:progress', 'op:log', 'auto:progress', 'ui:prompt', 'ui:error', 'ui:lang', 'ui:fullscreen', 'menu:cmd', 'run:output', 'ui:update'];

// 앱 화면(file:)에만 API 를 연다. 대화상자를 꺼내 띄우는 빈 창(about:blank)에는 열지 않는다.
if (location.protocol === 'file:') contextBridge.exposeInMainWorld('api', {
  store: {
    get: invoke('store:get'),
    saveSession: invoke('store:saveSession'),
    duplicateSession: invoke('store:duplicateSession'),
    archiveSession: invoke('store:archiveSession'),
    deleteSession: invoke('store:deleteSession'),
    addFolder: invoke('store:addFolder'),
    renameFolder: invoke('store:renameFolder'),
    moveItem: invoke('store:moveItem'),
    deleteFolder: invoke('store:deleteFolder'),
    saveSnippet: invoke('store:saveSnippet'),
    deleteSnippet: invoke('store:deleteSnippet'),
    saveDeploy: invoke('store:saveDeploy'),
    duplicateDeploy: invoke('store:duplicateDeploy'),
    archiveDeploy: invoke('store:archiveDeploy'),
    moveTask: invoke('store:moveTask'),
    addTaskFolder: invoke('store:addTaskFolder'),
    renameTaskFolder: invoke('store:renameTaskFolder'),
    deleteTaskFolder: invoke('store:deleteTaskFolder'),
    deleteDeploy: invoke('store:deleteDeploy'),
    deployRuns: invoke('store:deployRuns'),
    deployRunOutput: invoke('store:deployRunOutput'),
    clearDeployRuns: invoke('store:clearDeployRuns'),
    importSshConfig: invoke('store:importSshConfig'),
    pickKey: invoke('store:pickKey'),
  },
  ssh: {
    connect: invoke('ssh:connect'),
    cwd: invoke('ssh:cwd'),
    input: (paneId, data, binary) => ipcRenderer.send('ssh:input', paneId, data, !!binary),
    resize: (paneId, cols, rows) => ipcRenderer.send('ssh:resize', paneId, cols, rows),
    close: (paneId) => ipcRenderer.send('ssh:close', paneId),
    autoStop: (paneId) => ipcRenderer.send('ssh:autoStop', paneId),
  },
  sftp: {
    list: invoke('sftp:list'),
    mkdir: invoke('sftp:mkdir'),
    rename: invoke('sftp:rename'),
    remove: invoke('sftp:remove'),
    download: invoke('sftp:download'),
    upload: invoke('sftp:upload'),
    pickUpload: invoke('sftp:pickUpload'),
  },
  app: {
    about: invoke('app:about'),
    openHome: invoke('app:openHome'),
    checkUpdate: invoke('app:checkUpdate'),
  },
  deploy: {
    run: invoke('deploy:run'),
    exportTasks: invoke('deploy:export'),
    importTasks: invoke('deploy:import'),
  },
  clip: {
    write: invoke('clip:write'),
  },
  confirm: invoke('ui:confirm'),
  promptReply: (id, value) => ipcRenderer.send('ui:promptReply', id, value),
  pathForFile: (file) => webUtils.getPathForFile(file),
  on(channel, fn) {
    if (!EVENTS.includes(channel)) throw new Error(`unknown channel: ${channel}`);
    ipcRenderer.on(channel, (_e, ...args) => fn(...args));
  },
});
