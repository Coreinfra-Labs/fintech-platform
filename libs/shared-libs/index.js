// Utilities
const { createLogger, getTraceFields } = require('./utils/logger');
const { initTelemetry, getServiceName, getResourceAttributes, api, createCounter, createHistogram } = require('./utils/telemetry');

// Middleware
const { errorHandler } = require('./middleware/errorHandler');
const { authMiddleware } = require('./middleware/auth');
const { rateLimitMiddleware } = require('./middleware/rateLimit');

// Services
const { KafkaService } = require('./services/kafka');

// Patterns
const { OutboxService, InboxService } = require('./patterns/outboxInbox');
const { DLQRetryPolicy } = require('./patterns/dlqRetryPolicy');

// Constants
const kafkaTopics = require('./constants/kafkaTopics');

// Validators
const { validateMessage } = require('./validators/kafkaSchemas');

module.exports = {
  // Utils
  createLogger,
  getTraceFields,
  initTelemetry,
  getServiceName,
  getResourceAttributes,
  api,
  createCounter,
  createHistogram,
  
  // Middleware
  errorHandler,
  authMiddleware,
  rateLimitMiddleware,
  
  // Services
  KafkaService,
  
  // Patterns
  OutboxService,
  InboxService,
  DLQRetryPolicy,
  
  // Constants
  kafkaTopics,
  
  // Validators
  validateMessage,
};
