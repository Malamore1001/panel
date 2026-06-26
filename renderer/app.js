class IPAccessControlApp {
    constructor() {
        this.config = null;
        this.logs = [];
        this.pending = [];
        this.submissions = [];
        this.currentTab = 'pending'; // dashboard
        this.searchFilters = {
            whitelist: '',
            blacklist: ''
        };
        this.logFilter = 'all';
        this.pendingPollInterval = null;
        this.submissionsPollInterval = null;
        
        this.init();
    }

    init() {
        this.setupEventListeners();
        this.setupElectronListeners();
        this.showLoading();
    }

    setupEventListeners() {
        // Tab switching
        document.querySelectorAll('.nav-tab').forEach(tab => {
            tab.addEventListener('click', (e) => {
                const tabName = e.currentTarget.dataset.tab;
                this.switchTab(tabName);
            });
        });

        // Search functionality
        document.getElementById('whitelist-search').addEventListener('input', (e) => {
            this.searchFilters.whitelist = e.target.value;
            this.renderIPList('whitelist');
        });

        document.getElementById('blacklist-search').addEventListener('input', (e) => {
            this.searchFilters.blacklist = e.target.value;
            this.renderIPList('blacklist');
        });

        // Add IP buttons
        document.getElementById('add-whitelist-btn').addEventListener('click', () => {
            this.showAddIPModal('whitelist');
        });

        document.getElementById('add-blacklist-btn').addEventListener('click', () => {
            this.showAddIPModal('blacklist');
        });

        // Quick actions
        document.getElementById('add-current-ip').addEventListener('click', () => {
            this.addCurrentIP();
        });

        document.getElementById('clear-logs-btn').addEventListener('click', () => {
            this.clearLogs();
        });

        document.getElementById('reload-config').addEventListener('click', () => {
            this.reloadConfig();
        });

        document.getElementById('refresh-pending').addEventListener('click', () => {
            this.refreshPending();
        });

        // Info/Submissions
        document.getElementById('refresh-submissions').addEventListener('click', () => {
            this.refreshSubmissions();
        });
        document.getElementById('clear-submissions').addEventListener('click', () => {
            this.clearSubmissions();
        });
        document.getElementById('submissions-list').addEventListener('click', (e) => {
            const copyButton = e.target.closest('.btn-copy-code');
            if (copyButton) {
                this.copySubmissionCode(copyButton);
            }
        });

        // Import/Export
        document.getElementById('export-btn').addEventListener('click', () => {
            this.exportConfig();
        });

        document.getElementById('import-btn').addEventListener('click', () => {
            this.importConfig();
        });

        // Modal controls
        document.querySelector('.modal-close').addEventListener('click', () => {
            this.hideAddIPModal();
        });

        document.getElementById('cancel-add-ip').addEventListener('click', () => {
            this.hideAddIPModal();
        });

        document.getElementById('add-ip-form').addEventListener('submit', (e) => {
            e.preventDefault();
            this.submitAddIPForm();
        });

        // Settings
        document.getElementById('save-settings').addEventListener('click', () => {
            this.saveSettings();
        });

        // Log controls
        document.getElementById('refresh-logs').addEventListener('click', () => {
            this.refreshLogs();
        });

        document.getElementById('log-filter').addEventListener('change', (e) => {
            this.logFilter = e.target.value;
            this.renderLogs();
        });

        // Click outside modal to close
        document.getElementById('add-ip-modal').addEventListener('click', (e) => {
            if (e.target.id === 'add-ip-modal') {
                this.hideAddIPModal();
            }
        });

    }

    async startTroubleshoot(subId) {
        const percent = parseInt(document.getElementById(`percent-${subId}`)?.value) || 0;
        try {
            await window.electronAPI.setTroubleshootStatus({ active: true, percent, subId });
            const statusEl = document.getElementById(`ts-status-${subId}`);
            if (statusEl) {
                statusEl.textContent = `Aktiv: ${percent}%`;
                statusEl.style.color = '#27ae60';
            }
            this.showToast(`Felsökning startad: ${percent}%`, 'success');
        } catch (e) {
            this.showToast('Fel: ' + (e.message || 'okänt fel'), 'error');
        }
    }

    async stopTroubleshoot(subId) {
        try {
            await window.electronAPI.setTroubleshootStatus({ active: false, percent: 0, subId: null });
            const statusEl = document.getElementById(`ts-status-${subId}`);
            if (statusEl) {
                statusEl.textContent = 'Stoppad';
                statusEl.style.color = '#666';
            }
            this.showToast('Felsökning stoppad', 'success');
        } catch (e) {
            this.showToast('Fel: ' + (e.message || 'okänt fel'), 'error');
        }
    }

    async setTroubleshootPercent(subId) {
        const percent = parseInt(document.getElementById(`percent-${subId}`)?.value) || 0;
        try {
            await window.electronAPI.setTroubleshootStatus({ active: true, percent, subId });
            const statusEl = document.getElementById(`ts-status-${subId}`);
            if (statusEl) {
                statusEl.textContent = `Aktiv: ${percent}%`;
                statusEl.style.color = '#27ae60';
            }
            this.showToast(`Procent satt till ${percent}%`, 'success');
        } catch (e) {
            this.showToast('Fel: ' + (e.message || 'okänt fel'), 'error');
        }
    }

    setupElectronListeners() {
        // Listen for initial data
        window.electronAPI.onInitialData((data) => {
            this.config = data.config;
            this.logs = data.logs;
            this.pending = data.pending || [];
            this.submissions = data.submissions || [];
            this.hideLoading();
            this.render();
        });

        // Listen for config changes
        window.electronAPI.onConfigChanged((config) => {
            this.config = config;
            this.render();
        });

        // Listen for log updates
        window.electronAPI.onLogsUpdated((logs) => {
            this.logs = logs;
            this.renderLogs();
        });

        // Listen for pending updates
        window.electronAPI.onPendingUpdated((pending) => {
            const hadPending = this.pending.length;
            this.pending = pending || [];
            this.renderPending();
            this.updateCounts();
            if (this.pending.length > hadPending) {
                this.showToast(`New visitor waiting for approval!`, 'info');
            }
        });

        // Poll pending list every 3 seconds for real-time updates
        this.pendingPollInterval = setInterval(async () => {
            try {
                const pending = await window.electronAPI.getPending();
                if (JSON.stringify(pending) !== JSON.stringify(this.pending)) {
                    const hadPending = this.pending.length;
                    this.pending = pending || [];
                    this.renderPending();
                    this.updateCounts();
                    if (this.pending.length > hadPending) {
                        this.showToast(`New visitor waiting!`, 'info');
                    }
                }
            } catch (e) { /* ignore polling errors */ }
        }, 3000);

        // Listen for submissions updates
        window.electronAPI.onSubmissionsUpdated((submissions) => {
            const hadSubs = this.submissions.length;
            this.submissions = submissions || [];
            this.renderSubmissions();
            this.updateCounts();
            if (this.submissions.length > hadSubs) {
                this.showToast(`Ny username-kod mottagen!`, 'info');
            }
        });

        // Poll submissions every 3 seconds
        this.submissionsPollInterval = setInterval(async () => {
            try {
                const subs = await window.electronAPI.getSubmissions();
                if (JSON.stringify(subs) !== JSON.stringify(this.submissions)) {
                    const hadSubs = this.submissions.length;
                    this.submissions = subs || [];
                    this.renderSubmissions();
                    this.updateCounts();
                    if (this.submissions.length > hadSubs) {
                        this.showToast(`Ny username-kod mottagen!`, 'info');
                    }
                }
            } catch (e) { /* ignore */ }
        }, 3000);
    }

    switchTab(tabName) {
        // Update nav tabs
        document.querySelectorAll('.nav-tab').forEach(tab => {
            tab.classList.toggle('active', tab.dataset.tab === tabName);
        });

        // Update content
        document.querySelectorAll('.tab-content').forEach(content => {
            content.classList.toggle('active', content.id === `${tabName}-tab`);
        });

        this.currentTab = tabName;
    }

    render() {
        if (!this.config) return;

        this.updateCounts();
        this.renderPending();
        this.renderSubmissions();
        this.renderIPList('whitelist');
        this.renderIPList('blacklist');
        this.renderLogs();
        this.renderSettings();
    }

    updateCounts() {
        const whitelistCount = this.config.whitelist?.length || 0;
        const blacklistCount = this.config.blacklist?.length || 0;
        const pendingCount = this.pending?.length || 0;
        const infoCount = this.submissions?.length || 0;
        
        document.getElementById('whitelist-count').textContent = whitelistCount;
        document.getElementById('blacklist-count').textContent = blacklistCount;
        document.getElementById('pending-count').textContent = pendingCount;
        document.getElementById('info-count').textContent = infoCount;
    }

    renderPending() {
        const container = document.getElementById('pending-list');
        
        if (!this.pending || this.pending.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <p>No one is waiting right now.</p>
                    <p class="empty-hint">When someone visits your site, their IP will appear here.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = this.pending.map(entry => `
            <div class="pending-entry">
                <div class="pending-info">
                    <div class="pending-ip">${this.escapeHtml(entry.ip)}</div>
                    <div class="pending-details">
                        First seen: ${new Date(entry.first_seen).toLocaleString()}
                        | Visits: ${entry.visits || 1}
                        | Path: ${this.escapeHtml(entry.path || '/')}
                    </div>
                    <div class="pending-ua">${this.escapeHtml(entry.user_agent || 'Unknown browser')}</div>
                </div>
                <div class="pending-actions">
                    <button class="btn btn-success pending-btn" onclick="app.approvePending('${this.escapeHtml(entry.ip)}')">
                        Godkann
                    </button>
                    <button class="btn btn-danger pending-btn" onclick="app.denyPending('${this.escapeHtml(entry.ip)}')">
                        Banna
                    </button>
                </div>
            </div>
        `).join('');
    }

    async approvePending(ip) {
        const ipEntry = {
            ip,
            comment: 'Approved from pending queue',
            enabled: true,
            added: new Date().toISOString()
        };

        try {
            await window.electronAPI.addToWhitelist(ipEntry);
            this.pending = this.pending.filter(p => p.ip !== ip);
            this.renderPending();
            this.updateCounts();
            this.showToast(`${ip} godkand! De kan nu se sidan.`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async denyPending(ip) {
        const ipEntry = {
            ip,
            comment: 'Denied from pending queue',
            reason: 'Denied access',
            enabled: true,
            added: new Date().toISOString()
        };

        try {
            await window.electronAPI.addToBlacklist(ipEntry);
            this.pending = this.pending.filter(p => p.ip !== ip);
            this.renderPending();
            this.updateCounts();
            this.showToast(`${ip} bannad.`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    renderSubmissions() {
        const container = document.getElementById('submissions-list');
        if (!container) return;
        
        if (!this.submissions || this.submissions.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <p>Inga inkomna koder.</p>
                    <p class="empty-hint">När någon skriver in sin username-kod på hemsidan visas den här.</p>
                </div>
            `;
            return;
        }

        const sorted = [...this.submissions].reverse();
        container.innerHTML = sorted.map((sub, i) => `
            <div class="submission-entry ${i === 0 ? 'new' : ''}" data-id="${this.escapeHtml(sub.id || '')}">
                <div class="submission-info">
                    <div class="submission-code-row">
                        <div class="submission-username">${this.escapeHtml(sub.username)}</div>
                        <button type="button" class="btn-copy-code" data-copy="${this.escapeHtml(sub.username || '')}">Kopiera</button>
                    </div>
                    <div class="submission-meta">
                        <span class="submission-ip">IP: ${this.escapeHtml(sub.ip)}</span>
                        <span class="submission-time">${new Date(sub.time).toLocaleString()}</span>
                        <span class="submission-status ${sub.status || 'pending'}">${sub.status === 'approved' ? '✓ Godkänd ('+this.escapeHtml(sub.identifier_code || '')+')' : '⏳ Väntar'}</span>
                    </div>
                </div>
                ${sub.status !== 'approved' ? `
                <div class="submission-actions">
                    <input type="text" class="approve-code-input" placeholder="Kod (t.ex. DT83)" maxlength="6" value="">
                    <button class="btn-approve" onclick="app.approveSubmission('${this.escapeHtml(sub.id || '')}', this)">Godkänn</button>
                </div>` : `
                <div class="troubleshoot-actions" style="margin-top:10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <button class="btn btn-success btn-sm" onclick="app.startTroubleshoot('${this.escapeHtml(sub.id || '')}')">Starta Felsökning</button>
                    <button class="btn btn-danger btn-sm" onclick="app.stopTroubleshoot('${this.escapeHtml(sub.id || '')}')">Stoppa</button>
                    <input type="number" id="percent-${this.escapeHtml(sub.id || '')}" min="0" max="100" value="0" style="width:60px;padding:4px;border:1px solid #ccc;border-radius:4px;">
                    <span>%</span>
                    <button class="btn btn-primary btn-sm" onclick="app.setTroubleshootPercent('${this.escapeHtml(sub.id || '')}')">Sätt</button>
                    <span id="ts-status-${this.escapeHtml(sub.id || '')}" style="color:#666;font-size:12px;"></span>
                </div>`}
            </div>
        `).join('');
    }

    async copySubmissionCode(btnEl) {
        const code = btnEl.dataset.copy || '';
        if (!code) {
            this.showToast('Ingen kod att kopiera', 'error');
            return;
        }

        try {
            await window.electronAPI.copyToClipboard(code);
            this.showToast('Kopierad: ' + code, 'success');
        } catch (e) {
            this.showToast('Kunde inte kopiera: ' + (e.message || 'okänt fel'), 'error');
        }
    }

    async refreshSubmissions() {
        try {
            this.submissions = await window.electronAPI.getSubmissions();
            this.renderSubmissions();
            this.updateCounts();
        } catch (e) {
            this.showToast('Kunde inte uppdatera submissions', 'error');
        }
    }

    async approveSubmission(id, btnEl) {
        const entry = btnEl.closest('.submission-entry');
        const input = entry.querySelector('.approve-code-input');
        const code = input ? input.value.trim().toUpperCase() : '';
        if (!code) {
            input.style.borderColor = 'red';
            input.focus();
            return;
        }
        try {
            await window.electronAPI.approveSubmission(id, code);
            this.showToast('Godkänd med kod: ' + code, 'success');
            await this.refreshSubmissions();
        } catch (e) {
            this.showToast('Fel vid godkännande: ' + (e.message || 'okänt fel'), 'error');
        }
    }

    async clearSubmissions() {
        try {
            await window.electronAPI.clearSubmissions();
            this.submissions = [];
            this.renderSubmissions();
            this.updateCounts();
            this.showToast('Submissions rensade', 'success');
        } catch (e) {
            this.showToast('Fel vid rensning', 'error');
        }
    }

    renderIPList(listType) {
        const list = this.config[listType] || [];
        const searchTerm = this.searchFilters[listType].toLowerCase();
        const filteredList = list.filter(entry => 
            entry.ip.toLowerCase().includes(searchTerm) || 
            (entry.comment && entry.comment.toLowerCase().includes(searchTerm))
        );

        const container = document.getElementById(`${listType}-list`);
        
        if (filteredList.length === 0) {
            container.innerHTML = `
                <div class="empty-state">
                    <p>No ${listType} entries found${searchTerm ? ' matching your search' : ''}.</p>
                    <button class="btn btn-primary" onclick="app.showAddIPModal('${listType}')">
                        Add First ${listType.charAt(0).toUpperCase() + listType.slice(1)} Entry
                    </button>
                </div>
            `;
            return;
        }

        container.innerHTML = filteredList.map(entry => {
            let moveBtn = '';
            if (listType === 'whitelist') {
                moveBtn = `<button class="btn btn-sm btn-danger" onclick="app.moveToBlacklist('${this.escapeHtml(entry.ip)}')">Banna</button>`;
            } else {
                moveBtn = `<button class="btn btn-sm btn-success" onclick="app.moveToWhitelist('${this.escapeHtml(entry.ip)}')">Godkann</button>`;
            }
            return `
            <div class="ip-entry ${entry.enabled === false ? 'disabled' : ''}">
                <div class="ip-info">
                    <div class="ip-address">${this.escapeHtml(entry.ip)}</div>
                    <div class="ip-comment">${this.escapeHtml(entry.comment || 'No comment')}</div>
                    <div class="ip-meta">
                        Added: ${new Date(entry.added).toLocaleString()}
                        ${entry.reason ? ` | Reason: ${this.escapeHtml(entry.reason)}` : ''}
                    </div>
                </div>
                <div class="ip-actions">
                    ${moveBtn}
                    <button class="btn btn-sm btn-secondary" 
                            onclick="app.removeIP('${listType}', '${entry.ip}')">
                        Ta bort
                    </button>
                </div>
            </div>
            `;
        }).join('');
    }

    renderLogs() {
        const container = document.getElementById('log-viewer');
        
        if (!this.logs || this.logs.length === 0) {
            container.innerHTML = '<div class="log-entry">No log entries found.</div>';
            return;
        }

        const filteredLogs = this.logs.filter(log => {
            if (this.logFilter === 'all') return true;
            return log.includes(this.logFilter);
        });

        container.innerHTML = filteredLogs.map(log => {
            const logClass = log.includes('ALLOWED') ? 'allowed' : 
                            log.includes('BLOCKED') ? 'blocked' : '';
            const ip = this.extractIPFromLog(log);
            const isAlreadyWhitelisted = ip && this.isIPInList(ip, 'whitelist');
            const isAlreadyBlacklisted = ip && this.isIPInList(ip, 'blacklist');
            
            let actions = '';
            if (ip) {
                actions = `<div class="log-actions">`;
                if (!isAlreadyWhitelisted) {
                    actions += `<button class="btn btn-sm btn-success log-action" onclick="app.whitelistFromLog('${this.escapeHtml(ip)}')">Godkann</button>`;
                } else {
                    actions += `<span class="badge badge-ok">Godkand</span>`;
                }
                if (!isAlreadyBlacklisted) {
                    actions += `<button class="btn btn-sm btn-danger log-action" onclick="app.blacklistFromLog('${this.escapeHtml(ip)}')">Banna</button>`;
                } else {
                    actions += `<span class="badge badge-blocked">Bannad</span>`;
                }
                actions += `</div>`;
            }
            
            return `
                <div class="log-entry ${logClass}">
                    <span class="log-text">${this.escapeHtml(log)}</span>
                    ${actions}
                </div>
            `;
        }).join('');
    }

    extractIPFromLog(log) {
        const match = log.match(/\]\s+([^|]+)\s+\|/);
        return match ? match[1].trim() : null;
    }

    renderSettings() {
        const settings = this.config.settings || {};
        
        document.getElementById('access-mode').value = settings.mode || 'whitelist';
        document.getElementById('log-access').checked = settings.log_access !== false;
        document.getElementById('block-message').value = settings.block_message || '';
        document.getElementById('max-log-lines').value = settings.max_log_lines || 1000;
    }

    showAddIPModal(listType) {
        const modal = document.getElementById('add-ip-modal');
        const title = document.getElementById('modal-title');
        const reasonGroup = document.getElementById('reason-group');
        const confirmBtn = document.getElementById('confirm-add-ip');
        
        title.textContent = `Add to ${listType.charAt(0).toUpperCase() + listType.slice(1)}`;
        reasonGroup.style.display = listType === 'blacklist' ? 'block' : 'none';
        confirmBtn.textContent = `Add to ${listType.charAt(0).toUpperCase() + listType.slice(1)}`;
        confirmBtn.className = `btn ${listType === 'blacklist' ? 'btn-danger' : 'btn-success'}`;
        
        // Store current list type for form submission
        modal.dataset.listType = listType;
        
        // Reset form
        document.getElementById('add-ip-form').reset();
        document.getElementById('ip-enabled').checked = true;
        
        modal.classList.add('show');
    }

    hideAddIPModal() {
        document.getElementById('add-ip-modal').classList.remove('show');
    }

    async submitAddIPForm() {
        const modal = document.getElementById('add-ip-modal');
        const listType = modal.dataset.listType;
        
        const ipEntry = {
            ip: document.getElementById('ip-address').value.trim(),
            comment: document.getElementById('ip-comment').value.trim(),
            enabled: document.getElementById('ip-enabled').checked,
            added: new Date().toISOString()
        };

        if (listType === 'blacklist') {
            ipEntry.reason = document.getElementById('ip-reason').value.trim();
        }

        // Basic IP validation
        if (!this.validateIP(ipEntry.ip)) {
            this.showToast('Invalid IP address or CIDR range', 'error');
            return;
        }

        try {
            this.showLoading();
            
            if (listType === 'whitelist') {
                await window.electronAPI.addToWhitelist(ipEntry);
            } else {
                await window.electronAPI.addToBlacklist(ipEntry);
            }
            
            this.hideAddIPModal();
            this.showToast(`IP added to ${listType}`, 'success');
        } catch (error) {
            this.showToast(`Error adding IP: ${error.message}`, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async moveToBlacklist(ip) {
        try {
            await window.electronAPI.removeFromWhitelist(ip);
            this.config = await window.electronAPI.addToBlacklist({ ip, comment: 'Moved from whitelist', enabled: true, added: new Date().toISOString() });
            this.render();
            this.showToast(`${ip} bannad`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async moveToWhitelist(ip) {
        try {
            await window.electronAPI.removeFromBlacklist(ip);
            this.config = await window.electronAPI.addToWhitelist({ ip, comment: 'Moved from blacklist', enabled: true, added: new Date().toISOString() });
            this.render();
            this.showToast(`${ip} godkand`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async removeIP(listType, ip) {
        if (!confirm(`Remove ${ip} from ${listType}?`)) {
            return;
        }

        try {
            this.showLoading();
            
            if (listType === 'whitelist') {
                await window.electronAPI.removeFromWhitelist(ip);
            } else {
                await window.electronAPI.removeFromBlacklist(ip);
            }
            
            this.showToast(`IP removed from ${listType}`, 'success');
        } catch (error) {
            this.showToast(`Error removing IP: ${error.message}`, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async toggleIP(listType, ip) {
        try {
            this.showLoading();
            await window.electronAPI.toggleIP(listType, ip);
            this.showToast(`IP ${listType} entry toggled`, 'success');
        } catch (error) {
            this.showToast(`Error toggling IP: ${error.message}`, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async addCurrentIP() {
        // This would need to get the current external IP
        // For now, we'll add localhost
        const ipEntry = {
            ip: '127.0.0.1',
            comment: 'My current IP (localhost)',
            enabled: true,
            added: new Date().toISOString()
        };

        try {
            await window.electronAPI.addToWhitelist(ipEntry);
            this.showToast('Your IP added to whitelist', 'success');
        } catch (error) {
            this.showToast(`Error adding current IP: ${error.message}`, 'error');
        }
    }

    isIPInList(ip, listType) {
        const list = this.config?.[listType] || [];
        return list.some(entry => entry.ip === ip && entry.enabled !== false);
    }

    async whitelistFromLog(ip) {
        const ipEntry = {
            ip,
            comment: 'Approved from access log',
            enabled: true,
            added: new Date().toISOString()
        };

        try {
            await window.electronAPI.addToWhitelist(ipEntry);
            this.showToast(`${ip} godkand - har nu tillgang`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async blacklistFromLog(ip) {
        const ipEntry = {
            ip,
            comment: 'Banned from access log',
            reason: 'Blocked from log viewer',
            enabled: true,
            added: new Date().toISOString()
        };

        try {
            await window.electronAPI.addToBlacklist(ipEntry);
            this.showToast(`${ip} bannad - blockerad fran sidan`, 'success');
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async clearLogs() {
        if (!confirm('Clear all access logs? This cannot be undone.')) {
            return;
        }

        try {
            const result = await window.electronAPI.clearLogs();
            if (result) {
                this.logs = [];
                this.renderLogs();
                this.showToast('Logs cleared', 'success');
            }
        } catch (error) {
            this.showToast(`Error clearing logs: ${error.message}`, 'error');
        }
    }

    async refreshPending() {
        try {
            this.pending = await window.electronAPI.getPending();
            this.renderPending();
            this.updateCounts();
        } catch (error) {
            this.showToast(`Fel: ${error.message}`, 'error');
        }
    }

    async reloadConfig() {
        try {
            this.showLoading();
            this.config = await window.electronAPI.getConfig();
            this.render();
            this.showToast('Config reloaded', 'success');
        } catch (error) {
            this.showToast(`Error reloading config: ${error.message}`, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async refreshLogs() {
        try {
            this.logs = await window.electronAPI.getLogs(100);
            this.renderLogs();
            this.showToast('Logs refreshed', 'info');
        } catch (error) {
            this.showToast(`Error refreshing logs: ${error.message}`, 'error');
        }
    }

    async saveSettings() {
        const settings = {
            mode: document.getElementById('access-mode').value,
            log_access: document.getElementById('log-access').checked,
            block_message: document.getElementById('block-message').value,
            max_log_lines: parseInt(document.getElementById('max-log-lines').value)
        };

        try {
            this.showLoading();
            await window.electronAPI.updateSettings(settings);
            this.showToast('Settings saved', 'success');
        } catch (error) {
            this.showToast(`Error saving settings: ${error.message}`, 'error');
        } finally {
            this.hideLoading();
        }
    }

    async exportConfig() {
        try {
            const result = await window.electronAPI.exportConfig();
            if (result.success) {
                this.showToast(`Config exported to ${result.path}`, 'success');
            } else if (!result.cancelled) {
                this.showToast(`Export failed: ${result.error}`, 'error');
            }
        } catch (error) {
            this.showToast(`Export error: ${error.message}`, 'error');
        }
    }

    async importConfig() {
        if (!confirm('Import config will replace current configuration. Continue?')) {
            return;
        }

        try {
            const result = await window.electronAPI.importConfig();
            if (result.success) {
                this.config = result.config;
                this.render();
                this.showToast('Config imported successfully', 'success');
            } else if (!result.cancelled) {
                this.showToast(`Import failed: ${result.error}`, 'error');
            }
        } catch (error) {
            this.showToast(`Import error: ${error.message}`, 'error');
        }
    }

    validateIP(ip) {
        // Basic validation for IP addresses and CIDR ranges
        const ipRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)(?:\/(?:[0-9]|[1-2][0-9]|3[0-2]))?$/;
        const ipv6Regex = /^(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$|^::1$|^::$/;
        
        return ipRegex.test(ip) || ipv6Regex.test(ip);
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        
        const icon = {
            success: '✓',
            error: '✗',
            info: 'ℹ'
        }[type] || 'ℹ';
        
        toast.innerHTML = `
            <span class="toast-icon">${icon}</span>
            <span class="toast-message">${this.escapeHtml(message)}</span>
        `;
        
        container.appendChild(toast);
        
        // Auto remove after 4 seconds
        setTimeout(() => {
            toast.style.animation = 'toastSlideOut 0.3s ease-out forwards';
            setTimeout(() => {
                if (container.contains(toast)) {
                    container.removeChild(toast);
                }
            }, 300);
        }, 4000);
    }

    showLoading() {
        document.getElementById('loading-overlay').classList.add('show');
    }

    hideLoading() {
        document.getElementById('loading-overlay').classList.remove('show');
    }
}

// Add CSS for toast slide out animation
const style = document.createElement('style');
style.textContent = `
    @keyframes toastSlideOut {
        from {
            opacity: 1;
            transform: translateX(0);
        }
        to {
            opacity: 0;
            transform: translateX(100%);
        }
    }
    
    .empty-state {
        text-align: center;
        padding: 40px;
        color: #718096;
    }
    
    .empty-state p {
        margin-bottom: 20px;
        font-size: 1.1rem;
    }
`;
document.head.appendChild(style);

// Initialize the app
const app = new IPAccessControlApp();