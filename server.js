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
        executablePath: '/usr/bin/chromium', // Points to the Docker installed Chromium
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ]
    }
});

let isReady = false;

client.on('qr', (qr) => {
    console.log('\n======================================================');
    console.log('📱 SCAN THIS QR CODE WITH WHATSAPP:');
    // This creates a clickable link that opens a clear image of the QR code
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
        info: client.info
            ? { pushname: client.info.pushname, wid: client.info.wid }
            : null
    });
});

// ----------------------------------------------------------------
// Send a message
// POST /send
// body: { number: "254712345678", message: "Hello" }
// ----------------------------------------------------------------
app.post('/send', async (req, res) => {
    if (!isReady) {
        return res.status(503).json({ error: 'WhatsApp client not ready. Scan QR first.' });
    }

    const { number, message } = req.body;
    if (!number || !message) {
        return res.status(400).json({ error: 'Missing number or message' });
    }

    // Sanitize: only digits
    const cleaned = String(number).replace(/[^0-9]/g, '');
    if (cleaned.length < 9) {
        return res.status(400).json({ error: 'Invalid number' });
    }

    const chatId = `${cleaned}@c.us`;

    try {
        // Check the number is registered on WhatsApp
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
// Start Server (ONLY ONCE)
// ----------------------------------------------------------------
app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Bridge running on port ${PORT}`);
    console.log('   Waiting for WhatsApp QR scan...\n');
});

client.initialize();

// Graceful shutdown
process.on('SIGINT', async () => {
    console.log('\nShutting down...');
    try { await client.destroy(); } catch (e) {}
    process.exit(0);
});