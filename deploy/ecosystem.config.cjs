// PM2 process definition. Copied to /var/www/applyemail/shared/ecosystem.config.cjs
// by deploy/remote-deploy.sh so `pm2 save` and reboot startup always point at
// a stable path (not a release directory that later gets pruned).
const path = require("node:path");

const appDir = path.resolve(__dirname, "..");

module.exports = {
  apps: [
    {
      name: "applyemail-api",
      cwd: path.join(appDir, "current", "server"),
      script: "dist/index.js",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_restarts: 20,
      restart_delay: 3000,
      kill_timeout: 10000,
      max_memory_restart: "450M",
      time: true,
      merge_logs: true,
      out_file: path.join(appDir, "shared/logs/api.out.log"),
      error_file: path.join(appDir, "shared/logs/api.err.log"),
      env: {
        NODE_ENV: "production"
      }
    }
  ]
};
