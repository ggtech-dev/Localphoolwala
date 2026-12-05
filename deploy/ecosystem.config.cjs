// PM2 process file for the API.  pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'localphoolwala-api',
      cwd: __dirname + '/../backend',
      script: 'src/index.js',
      instances: 1, // the "new order" live banner keeps listeners in memory: run one instance
      env: { NODE_ENV: 'production' },
      max_memory_restart: '400M',
      time: true,
    },
  ],
};
