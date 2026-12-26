import { loadConfig } from './config/env';
import { createApp } from './app';
import { log } from './lib/logger';

const config = loadConfig();
const app = createApp(config);

app.listen(config.port, '0.0.0.0', () => {
  log('info', 'Smart Retail OS API started', {
    port: config.port,
    nodeEnv: config.nodeEnv,
    dataStoreMode: config.dataStoreMode,
  });
});
