// PM2 config: `pm2 start ecosystem.config.cjs` lalu `pm2 save && pm2 startup`.
// Cocok untuk VPS kecil (1 vCPU / 1 GB) supaya bot hidup 24/7 tanpa pairing ulang.
module.exports = {
    apps: [
        {
            name: "luoyisse-bot",
            script: "src/main.js",
            cwd: __dirname,
            // Batasi heap supaya tidak OOM di RAM 1 GB (sisakan untuk OS + ffmpeg).
            node_args: "--max-old-space-size=448",
            instances: 1,
            exec_mode: "fork",
            autorestart: true,
            max_restarts: 1000,
            min_uptime: "20s",
            restart_delay: 3000,
            exp_backoff_restart_delay: 200,
            max_memory_restart: "600M",
            kill_timeout: 8000,
            time: true,
            output: "logs/out.log",
            error: "logs/err.log",
            env: {
                NODE_ENV: "production",
            },
        },
    ],
};
