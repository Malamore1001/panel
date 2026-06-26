const { app, BrowserWindow, ipcMain, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const crypto = require('crypto');
const chokidar = require('chokidar');

class IPAccessControlApp {
  constructor() {
    this.mainWindow = null;
    this.configPath = path.join(__dirname, '..', 'config', 'ip_config.json');
    this.logPath = path.join(__dirname, '..', 'config', 'access.log');
    this.pendingPath = path.join(__dirname, '..', 'config', 'pending.json');
    this.configWatcher = null;
    this.logWatcher = null;
    this.pendingWatcher = null;
    this.submissionsPath = path.join(__dirname, '..', 'config', 'submissions.json');
    this.submissionsWatcher = null;
  }

  async removeFromPending(ip) {
    try {
      const data = await fs.readFile(this.pendingPath, 'utf8');
      const pending = JSON.parse(data);
      if (pending[ip]) {
        delete pending[ip];
        await fs.writeFile(this.pendingPath, JSON.stringify(pending, null, 2), 'utf8');
      }
    } catch (error) {
      // File might not exist yet, that's fine
    }
  }

  async createWindow() {
    this.mainWindow = new BrowserWindow({
      width: 1200,
      height: 800,
      minWidth: 800,
      minHeight: 600,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        preload: path.join(__dirname, 'preload.js')
      },
      icon: path.join(__dirname, 'assets', 'icon.png'), // We'll add this later
      show: false,
      titleBarStyle: 'default'
    });

    await this.mainWindow.loadFile('renderer/index.html');

    this.mainWindow.once('ready-to-show', () => {
      this.mainWindow.center();
      this.mainWindow.show();
      this.mainWindow.focus();
      if (process.argv.includes('--dev')) {
        this.mainWindow.webContents.openDevTools();
      }
    });

    this.mainWindow.on('closed', () => {
      this.mainWindow = null;
    });

    // Set up file watchers
    this.setupFileWatchers();
    
    // Load initial data
    this.sendInitialData();
  }

  setupFileWatchers() {
    // Watch config file for changes
    this.configWatcher = chokidar.watch(this.configPath, {persistent: true});
    this.configWatcher.on('change', async () => {
      try {
        const config = await this.loadConfig();
        this.mainWindow?.webContents.send('config-changed', config);
      } catch (error) {
        console.error('Error loading config:', error);
      }
    });

    // Watch log file for changes  
    this.logWatcher = chokidar.watch(this.logPath, {persistent: true});
    this.logWatcher.on('change', async () => {
      try {
        const logs = await this.loadRecentLogs();
        this.mainWindow?.webContents.send('logs-updated', logs);
      } catch (error) {
        console.error('Error loading logs:', error);
      }
    });

    // Watch pending file for changes
    this.pendingWatcher = chokidar.watch(this.pendingPath, {persistent: true});
    this.pendingWatcher.on('change', async () => {
      try {
        const pending = await this.loadPending();
        this.mainWindow?.webContents.send('pending-updated', pending);
      } catch (error) {
        console.error('Error loading pending:', error);
      }
    });

    // Watch submissions file for changes
    this.submissionsWatcher = chokidar.watch(this.submissionsPath, {persistent: true});
    this.submissionsWatcher.on('change', async () => {
      try {
        const submissions = await this.loadSubmissions();
        this.mainWindow?.webContents.send('submissions-updated', submissions);
      } catch (error) {
        console.error('Error loading submissions:', error);
      }
    });
  }

  async loadConfig() {
    try {
      const data = await fs.readFile(this.configPath, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      console.error('Error reading config:', error);
      return {
        whitelist: [],
        blacklist: [],
        settings: { mode: 'whitelist', log_access: true }
      };
    }
  }

  async saveConfig(config) {
    try {
      // Update metadata
      config.metadata = config.metadata || {};
      config.metadata.last_modified = new Date().toISOString();
      config.metadata.total_whitelist = config.whitelist?.length || 0;
      config.metadata.total_blacklist = config.blacklist?.length || 0;

      const data = JSON.stringify(config, null, 2);
      await fs.writeFile(this.configPath, data, 'utf8');
      return true;
    } catch (error) {
      console.error('Error saving config:', error);
      throw error;
    }
  }

  async loadRecentLogs(lines = 100) {
    try {
      const data = await fs.readFile(this.logPath, 'utf8');
      const logLines = data.trim().split('\n').filter(line => line.trim() && !line.startsWith('#'));
      return logLines.slice(-lines).reverse(); // Most recent first
    } catch (error) {
      console.error('Error reading logs:', error);
      return [];
    }
  }

  async loadPending() {
    try {
      const data = await fs.readFile(this.pendingPath, 'utf8');
      const pending = JSON.parse(data);
      return Object.values(pending);
    } catch (error) {
      return [];
    }
  }

  async loadSubmissions() {
    try {
      return await this.readSubmissions();
    } catch (error) {
      return [];
    }
  }

  async readSubmissions() {
    let data = '';
    try {
      data = await fs.readFile(this.submissionsPath, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }

    if (!data.trim()) {
      await this.writeSubmissions([]);
      return [];
    }

    let submissions;
    try {
      submissions = JSON.parse(data);
    } catch (error) {
      const backupPath = `${this.submissionsPath}.invalid-${Date.now()}.bak`;
      await fs.writeFile(backupPath, data, 'utf8');
      await this.writeSubmissions([]);
      return [];
    }

    if (!Array.isArray(submissions)) {
      await this.writeSubmissions([]);
      return [];
    }

    let changed = false;
    const normalized = submissions
      .filter((sub) => sub && typeof sub === 'object')
      .map((sub) => {
        const next = { ...sub };
        if (!next.id) {
          next.id = crypto.randomUUID().slice(0, 8);
          changed = true;
        }
        if (!next.status) {
          next.status = 'pending';
          changed = true;
        }
        if (typeof next.identifier_code !== 'string') {
          next.identifier_code = '';
          changed = true;
        }
        return next;
      });

    if (normalized.length !== submissions.length || changed) {
      await this.writeSubmissions(normalized);
    }

    return normalized;
  }

  async writeSubmissions(submissions) {
    await fs.writeFile(this.submissionsPath, `${JSON.stringify(submissions, null, 2)}\n`, 'utf8');
  }

  async sendInitialData() {
    try {
      const config = await this.loadConfig();
      const logs = await this.loadRecentLogs();
      const pending = await this.loadPending();
      
      this.mainWindow?.webContents.send('initial-data', {
        config,
        logs,
        pending,
        submissions: await this.loadSubmissions()
      });
    } catch (error) {
      console.error('Error sending initial data:', error);
    }
  }

  setupIpcHandlers() {
    // Get current config
    ipcMain.handle('get-config', async () => {
      return await this.loadConfig();
    });

    // Save config
    ipcMain.handle('save-config', async (event, config) => {
      return await this.saveConfig(config);
    });

    // Add IP to whitelist
    ipcMain.handle('add-whitelist', async (event, ipEntry) => {
      const config = await this.loadConfig();
      config.whitelist = config.whitelist || [];
      
      // Add timestamp if not present
      ipEntry.added = ipEntry.added || new Date().toISOString();
      ipEntry.enabled = ipEntry.enabled !== false; // Default to enabled
      
      const existing = config.whitelist.find(entry => entry.ip === ipEntry.ip);
      if (existing) {
        Object.assign(existing, ipEntry);
      } else {
        config.whitelist.push(ipEntry);
      }
      await this.saveConfig(config);
      await this.removeFromPending(ipEntry.ip);
      return config;
    });

    // Remove IP from whitelist
    ipcMain.handle('remove-whitelist', async (event, ip) => {
      const config = await this.loadConfig();
      config.whitelist = config.whitelist?.filter(entry => entry.ip !== ip) || [];
      await this.saveConfig(config);
      return config;
    });

    // Add IP to blacklist
    ipcMain.handle('add-blacklist', async (event, ipEntry) => {
      const config = await this.loadConfig();
      config.blacklist = config.blacklist || [];
      
      ipEntry.added = ipEntry.added || new Date().toISOString();
      ipEntry.enabled = ipEntry.enabled !== false;
      
      const existing = config.blacklist.find(entry => entry.ip === ipEntry.ip);
      if (existing) {
        Object.assign(existing, ipEntry);
      } else {
        config.blacklist.push(ipEntry);
      }
      await this.saveConfig(config);
      await this.removeFromPending(ipEntry.ip);
      return config;
    });

    // Remove IP from blacklist
    ipcMain.handle('remove-blacklist', async (event, ip) => {
      const config = await this.loadConfig();
      config.blacklist = config.blacklist?.filter(entry => entry.ip !== ip) || [];
      await this.saveConfig(config);
      return config;
    });

    // Toggle IP entry enabled/disabled
    ipcMain.handle('toggle-ip', async (event, listType, ip) => {
      const config = await this.loadConfig();
      const list = config[listType] || [];
      const entry = list.find(item => item.ip === ip);
      if (entry) {
        entry.enabled = !entry.enabled;
        await this.saveConfig(config);
      }
      return config;
    });

    // Update settings
    ipcMain.handle('update-settings', async (event, newSettings) => {
      const config = await this.loadConfig();
      config.settings = { ...config.settings, ...newSettings };
      await this.saveConfig(config);
      return config;
    });

    // Get pending IPs
    ipcMain.handle('get-pending', async () => {
      return await this.loadPending();
    });

    // Get submissions
    ipcMain.handle('get-submissions', async () => {
      return await this.loadSubmissions();
    });

    // Clear submissions
    ipcMain.handle('clear-submissions', async () => {
      await this.writeSubmissions([]);
      return true;
    });

    // Copy text to clipboard
    ipcMain.handle('copy-to-clipboard', async (event, text) => {
      clipboard.writeText(String(text || ''));
      return true;
    });

    // Approve submission - directly modify the JSON file
    ipcMain.handle('approve-submission', async (event, id, identifierCode) => {
      try {
        const cleanId = String(id || '').trim();
        const cleanCode = String(identifierCode || '').trim().toUpperCase();
        if (!cleanId) {
          throw new Error('Submission saknar ID. Tryck Refresh och försök igen.');
        }
        if (!cleanCode) {
          throw new Error('Kod saknas.');
        }

        const submissions = await this.readSubmissions();
        const submission = submissions.find((sub) => String(sub.id) === cleanId);
        if (!submission) {
          throw new Error(`Submission hittades inte: ${cleanId}`);
        }

        submission.status = 'approved';
        submission.identifier_code = cleanCode;
        await this.writeSubmissions(submissions);
        return { status: 'ok', submission };
      } catch (e) {
        throw new Error(e.message || 'Failed to approve submission');
      }
    });

    // Set troubleshoot status
    ipcMain.handle('set-troubleshoot-status', async (event, data) => {
      const troubleshootPath = path.join(__dirname, '..', 'config', 'troubleshoot.json');
      await fs.writeFile(troubleshootPath, JSON.stringify(data, null, 2), 'utf8');
      return true;
    });

    // Get recent logs
    ipcMain.handle('get-logs', async (event, lines = 100) => {
      return await this.loadRecentLogs(lines);
    });

    // Clear logs
    ipcMain.handle('clear-logs', async () => {
      try {
        await fs.writeFile(this.logPath, '# Access log cleared at ' + new Date().toISOString() + '\n', 'utf8');
        return true;
      } catch (error) {
        console.error('Error clearing logs:', error);
        return false;
      }
    });

    // Export config
    ipcMain.handle('export-config', async () => {
      const config = await this.loadConfig();
      const result = await dialog.showSaveDialog(this.mainWindow, {
        title: 'Export Configuration',
        defaultPath: `ip-config-${new Date().toISOString().split('T')[0]}.json`,
        filters: [
          { name: 'JSON Files', extensions: ['json'] },
          { name: 'All Files', extensions: ['*'] }
        ]
      });

      if (!result.canceled && result.filePath) {
        try {
          await fs.writeFile(result.filePath, JSON.stringify(config, null, 2));
          return { success: true, path: result.filePath };
        } catch (error) {
          return { success: false, error: error.message };
        }
      }
      return { success: false, cancelled: true };
    });

    // Import config
    ipcMain.handle('import-config', async () => {
      const result = await dialog.showOpenDialog(this.mainWindow, {
        title: 'Import Configuration',
        filters: [
          { name: 'JSON Files', extensions: ['json'] },
          { name: 'All Files', extensions: ['*'] }
        ],
        properties: ['openFile']
      });

      if (!result.canceled && result.filePaths.length > 0) {
        try {
          const data = await fs.readFile(result.filePaths[0], 'utf8');
          const importedConfig = JSON.parse(data);
          
          // Validate basic structure
          if (!importedConfig.whitelist && !importedConfig.blacklist) {
            throw new Error('Invalid config file format');
          }

          await this.saveConfig(importedConfig);
          return { success: true, config: importedConfig };
        } catch (error) {
          return { success: false, error: error.message };
        }
      }
      return { success: false, cancelled: true };
    });
  }

  async initialize() {
    await app.whenReady();
    this.setupIpcHandlers();
    await this.createWindow();

    app.on('window-all-closed', () => {
      if (process.platform !== 'darwin') {
        app.quit();
      }
    });

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await this.createWindow();
      }
    });
  }

  cleanup() {
    this.configWatcher?.close();
    this.logWatcher?.close();
    this.pendingWatcher?.close();
    this.submissionsWatcher?.close();
  }
}

// Initialize app
const accessControlApp = new IPAccessControlApp();

// Handle app events
app.on('before-quit', () => {
  accessControlApp.cleanup();
});

// Start the app
accessControlApp.initialize().catch(console.error);