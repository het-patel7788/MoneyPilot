const express = require('express');
const router = express.Router();
const { requireApiAuth } = require('../middleware/auth');
const {
  getTransactions,
  createTransaction,
  deleteTransaction,
  updateTransaction
} = require('../controllers/transactionController');
const {
  getInvestmentFamily,
  withdrawInvestment,
  editRootInvestment,
  editExitEvent,
  undoExitEvent,
  deleteInvestmentFamily
} = require('../controllers/investmentController');

// Standard Transaction Routes
router.get('/', requireApiAuth, getTransactions);
router.post('/', requireApiAuth, createTransaction);

// Investment Lifecycle & Exit Engine Routes
router.get('/family/:id', requireApiAuth, getInvestmentFamily);
router.post('/withdraw', requireApiAuth, withdrawInvestment);
router.put('/investment/:rootId/root', requireApiAuth, editRootInvestment);
router.put('/investment/:exitId/exit', requireApiAuth, editExitEvent);
router.post('/investment/:exitId/undo', requireApiAuth, undoExitEvent);
router.delete('/investment/:rootId/family', requireApiAuth, deleteInvestmentFamily);

// Single Record Update & Delete (keep below specific paths)
router.put('/:id', requireApiAuth, updateTransaction);
router.delete('/:id', requireApiAuth, deleteTransaction);

module.exports = router;