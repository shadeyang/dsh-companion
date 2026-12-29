const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('historyPanel', {
  list: (options) => ipcRenderer.invoke('history-list', options),
  body: (options) => ipcRenderer.invoke('history-body', options),
  copy: (options) => ipcRenderer.invoke('history-copy', options),
  exportMarkdown: (options) => ipcRenderer.invoke('history-markdown', options),
  onChange: (refresh) => {
    ipcRenderer.on('history-changed', () => refresh())
  },
})
