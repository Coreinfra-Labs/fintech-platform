const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const { User } = require('../models');
const { createLogger, createCounter } = require('fintech-shared-libs');

const router = express.Router();
const logger = createLogger('Auth-Routes');
const registrationAttempts = createCounter('user_registration_attempts', 'User registration attempts');
const authenticationAttempts = createCounter('authentication_attempts', 'Authentication attempts');

const registerSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
  firstName: Joi.string().required(),
  lastName: Joi.string().required(),
  phoneNumber: Joi.string().min(10).required(),
});

const loginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().required(),
});

// Register
router.post('/register', async (req, res) => {
  try {
    const { error, value } = registerSchema.validate(req.body);
    if (error) {
      registrationAttempts.add(1, { outcome: 'validation_error' });
      return res.status(400).json({ error: error.details[0].message });
    }

    const existingUser = await User.findOne({ where: { email: value.email } });
    if (existingUser) {
      registrationAttempts.add(1, { outcome: 'already_exists' });
      return res.status(400).json({ error: 'Email already registered' });
    }

    const user = await User.create({
      email: value.email,
      passwordHash: value.password,
      firstName: value.firstName,
      lastName: value.lastName,
      phoneNumber: value.phoneNumber,
    });

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '7d' }
    );

    logger.info(`User registered: ${user.id}`);
    registrationAttempts.add(1, { outcome: 'success' });

    res.status(201).json({
      message: 'Registration successful',
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
      },
      token,
    });
  } catch (error) {
    registrationAttempts.add(1, { outcome: 'failure' });
    logger.error('Registration error:', error);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { error, value } = loginSchema.validate(req.body);
    if (error) {
      authenticationAttempts.add(1, { outcome: 'validation_error' });
      return res.status(400).json({ error: error.details[0].message });
    }

    const user = await User.findOne({ where: { email: value.email } });
    if (!user) {
      authenticationAttempts.add(1, { outcome: 'invalid_credentials' });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const validPassword = await user.comparePassword(value.password);
    if (!validPassword) {
      authenticationAttempts.add(1, { outcome: 'invalid_credentials' });
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRE || '7d' }
    );

    logger.info(`User logged in: ${user.id}`);
    authenticationAttempts.add(1, { outcome: 'success' });

    res.json({
      message: 'Login successful',
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        kycStatus: user.kycStatus,
      },
      token,
    });
  } catch (error) {
    authenticationAttempts.add(1, { outcome: 'failure' });
    logger.error('Login error:', error);
    res.status(500).json({ error: 'Login failed' });
  }
});

// Verify token
router.post('/verify-token', (req, res) => {
  const { token } = req.body;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    res.json({ valid: true, userId: decoded.userId });
  } catch (error) {
    res.status(401).json({ valid: false, error: 'Invalid token' });
  }
});

module.exports = router;
