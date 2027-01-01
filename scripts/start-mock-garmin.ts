import { MockGarminServerController } from '../server/mockGarminServer.ts';

const PORT = Number(process.env.MOCK_GARMIN_PORT || 3099);
const controller = new MockGarminServerController(PORT);

controller
  .start()
  .then((state) => {
    console.log(`GateWay Mock Garmin Personal API listening on ${state.url} (loopback only)`);
    console.log(`Fault control endpoint: POST ${state.url}/__mock/control`);
  })
  .catch((err) => {
    console.error('Failed to start mock Garmin server:', err);
    process.exit(1);
  });

const shutdown = async () => {
  await controller.stop();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
