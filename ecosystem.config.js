module.exports = {
  apps: [{
    name: 'weixin-opencode-bot',
    script: './dist/index.js',
    interpreter: 'node',
    watch: false,
    autorestart: true,
    max_memory_restart: '500M',
    env: {
      NODE_ENV: 'production'
    }
  }]
};
