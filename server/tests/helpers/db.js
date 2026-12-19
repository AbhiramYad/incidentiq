const { before, after, afterEach } = require('node:test');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Load every model so their indexes are registered before init().
require('../../src/models/User');
require('../../src/models/Incident');
require('../../src/models/Alert');
require('../../src/models/PostMortem');
require('../../src/models/Counter');

let mongod;

/**
 * Gives each test file its own throwaway in-memory MongoDB, so tests never
 * touch the real Atlas database and can run offline.
 */
function useTestDb() {
  before(async () => {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
    // Build indexes up front: the partial unique indexes are part of the behaviour under test.
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  });

  afterEach(async () => {
    const collections = await mongoose.connection.db.collections();
    await Promise.all(collections.map((c) => c.deleteMany({})));
  });

  after(async () => {
    await mongoose.disconnect();
    await mongod?.stop();
  });
}

module.exports = { useTestDb };
