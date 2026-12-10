const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const express = require('express');

const app = express();
app.use(express.json({ limit: '1mb' }));

const PORT = process.env.PORT || 3000;

// ----------------------------------------------------------------
// Initialize WhatsApp client
// ----------------------------------------------------------------
const client = new Client({
    authStrategy: new LocalAuth({ dataPath: './.wwebjs_auth' }),
    puppeteer: {
        headless: true,
        executablePath: '/usr/bin/chromium',
        timeout: 120000, // INCREASED: 2 minutes to allow slow Render server to load
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu',
            '--js-flags="--max-old-space-size=256"' // Forces Node to use less memory
        ]
    }
});

let isReady = false;

client.on('qr', (qr) => {
    console.log('\n======================================================');
    console.log('📱 SCAN THIS QR CODE WITH WHATSAPP:');
    console.log(`👉 https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(qr)}`);
    console.log('======================================================\n');
});

client.on('authenticated', () => console.log('🔐 Authenticated'));
client.on('auth_failure', (m) => console.error('❌ Auth failure:', m));
client.on('disconnected', (r) => {
    isReady = false;
    console.warn('⚠️  Disconnected:', r);
});

client.on('ready', () => {
    isReady = true;
    console.log('✅ WhatsApp client is READY');
});

// ----------------------------------------------------------------
// Health check
// ----------------------------------------------------------------
app.get('/status', (req, res) => {
    res.json({
        ready: isReady,
        info: client.info ? { pushname: client.info.pushname, wid: client.info.wid } : null
    });
});

// ----------------------------------------------------------------
// Send a message
// ----------------------------------------------------------------
app.post('/send', async (req, res) => {
    if (!isReady) {
        console.log('⏳ Client not ready yet. Waiting for wake-up...');
        let waitTime = 0;
        // Wait up to 90 seconds for it to become ready
        while (!isReady && waitTime < 90000) {
            await new Promise(r => setTimeout(r, 2000)); 
            waitTime += 2000;
        }
    }

    if (!isReady) {
        return res.status(503).json({ error: 'WhatsApp client took too long to wake up. Please try again.' });
    }

    const { number, message } = req.body;
    if (!number || !message) {
        return res.status(400).json({ error: 'Missing number or message' });
    }

    const cleaned = String(number).replace(/[^0-9]/g, '');
    if (cleaned.length < 9) {
        return res.status(400).json({ error: 'Invalid number' });
    }

    const chatId = `${cleaned}@c.us`;

    try {
        const isRegistered = await client.isRegisteredUser(chatId);
        if (!isRegistered) {
            return res.status(400).json({ error: 'Number is not on WhatsApp' });
        }

        await client.sendMessage(chatId, message);
        console.log(`📤 Sent to ${cleaned}`);
        res.json({ success: true, number: cleaned });
    } catch (err) {
        console.error(`❌ Failed ${cleaned}:`, err.message);
        res.status(500).json({ error: err.message });
    }
});

// ----------------------------------------------------------------
// Start Server
// ----------------------------------------------------------------
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Bridge running on port ${PORT}`);
    console.log('   Waiting for WhatsApp QR scan...\n');
});

// CATCH INITIALIZATION ERRORS so the app doesn't crash and restart endlessly
client.initialize().catch(err => {
    console.error('❌ Failed to initialize WhatsApp client:', err.message);
});

process.on('SIGINT', async () => {
    console.log('\nShutting down...');
    try { await client.destroy(); } catch (e) {}
    process.exit(0);
});