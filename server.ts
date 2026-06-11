/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { db } from './server/db.js';
import { 
  assessMemberAI, 
  predictDefaulterAI, 
  recommendCycleAI, 
  suggestBusinessAI, 
  recommendSchemesAI, 
  chatbotAI 
} from './server/ai.js';

const localEnvPath = path.join(process.cwd(), '.env.local');
if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath });
} else {
  dotenv.config();
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware for parsing JSON requests
  app.use(express.json());

  // Log API requests
  app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
  });

  // ================= ADMIN AUTHENTICATION =================
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    
    // Simple, solid admin setup for village committees (Bachat Gat Pramukh)
    if ((username === 'admin' || username === 'pramukh') && password === 'shakti123') {
      return res.json({
        token: 'simulated-jwt-token-shaktisetu-2026',
        user: {
          username: username,
          role: 'Admin / Pramukh',
          villageName: 'Shirsuphal'
        }
      });
    }

    return res.status(401).json({ error: 'invalid credentials. Please use pramukh / shakti123' });
  });

  // ================= MEMBER MANAGEMENT =================
  app.get('/api/members', (req, res) => {
    res.json(db.members);
  });

  app.post('/api/members', (req, res) => {
    const { name, age, mobileNumber, address, occupation, monthlyIncome, photoUrl } = req.body;
    
    if (!name || !age || !mobileNumber || !occupation) {
      return res.status(400).json({ error: 'Missing compulsory fields: Name, Age, Mobile, and Occupation' });
    }

    const nextId = `MBR-${String(db.members.length + 1).padStart(3, '0')}`;
    const newMember = {
      id: nextId,
      name,
      age: Number(age),
      mobileNumber,
      address: address || 'Shirsuphal Village',
      occupation,
      monthlyIncome: Number(monthlyIncome || 0),
      photoUrl: photoUrl || `https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=200`,
      joinDate: new Date().toISOString().split('T')[0]
    };

    db.members.push(newMember);
    db.saveAll();

    res.status(201).json(newMember);
  });

  app.put('/api/members/:id', (req, res) => {
    const { id } = req.params;
    const { name, age, mobileNumber, address, occupation, monthlyIncome, photoUrl } = req.body;
    
    const index = db.members.findIndex(m => m.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Member not found' });
    }

    db.members[index] = {
      ...db.members[index],
      name: name || db.members[index].name,
      age: age ? Number(age) : db.members[index].age,
      mobileNumber: mobileNumber || db.members[index].mobileNumber,
      address: address || db.members[index].address,
      occupation: occupation || db.members[index].occupation,
      monthlyIncome: monthlyIncome !== undefined ? Number(monthlyIncome) : db.members[index].monthlyIncome,
      photoUrl: photoUrl || db.members[index].photoUrl
    };

    db.saveAll();
    res.json(db.members[index]);
  });

  app.delete('/api/members/:id', (req, res) => {
    const { id } = req.params;
    
    const index = db.members.findIndex(m => m.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Member not found' });
    }

    db.members.splice(index, 1);
    
    // Cascade delete or clear related constraints gracefully
    db.savings = db.savings.filter(s => s.memberId !== id);
    db.dues = db.dues.filter(d => d.memberId !== id);
    db.loans = db.loans.filter(l => l.memberId !== id);
    db.cycles = db.cycles.filter(c => c.recipientId !== id);

    db.saveAll();
    res.json({ success: true, message: `Member ${id} archived and deleted.` });
  });

  // ================= ATTENDANCE MANAGEMENT =================
  app.get('/api/attendance', (req, res) => {
    res.json(db.attendance);
  });

  app.post('/api/attendance', (req, res) => {
    const { title, date, attendees } = req.body;

    if (!title || !date || !attendees) {
      return res.status(400).json({ error: 'Missing title, date or attendees dictionary' });
    }

    const nextId = `MTG-${String(db.attendance.length + 1).padStart(3, '0')}`;
    const newMeeting = {
      id: nextId,
      title,
      date,
      attendees
    };

    db.attendance.push(newMeeting);
    db.saveAll();

    res.status(201).json(newMeeting);
  });

  // ================= SAVINGS MANAGEMENT =================
  app.get('/api/savings', (req, res) => {
    res.json(db.savings);
  });

  app.post('/api/savings', (req, res) => {
    const { memberId, amount, type, date, time } = req.body;

    if (!memberId || !amount || !type) {
      return res.status(400).json({ error: 'Missing memberId, amount or Savings type' });
    }

    const now = new Date();
    const defaultTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const nextId = `SAV-${String(db.savings.length + 1).padStart(3, '0')}`;
    const newRecord = {
      id: nextId,
      memberId,
      amount: Number(amount),
      type,
      date: date || now.toISOString().split('T')[0],
      time: time || defaultTime
    };

    db.savings.push(newRecord);

    // Resolve any corresponding pending due matching this savings payment and month
    const duesMatchIndex = db.dues.findIndex(d => d.memberId === memberId && d.status !== 'Paid');
    if (duesMatchIndex !== -1) {
      const due = db.dues[duesMatchIndex];
      const remainingPending = Math.max(0, due.pendingAmount - Number(amount));
      db.dues[duesMatchIndex] = {
        ...due,
        paidAmount: due.paidAmount + Number(amount),
        pendingAmount: remainingPending,
        status: remainingPending === 0 ? 'Paid' : due.status
      };
    }

    db.saveAll();
    res.status(201).json(newRecord);
  });

  // ================= PAYMENT & DUE TRACKING =================
  app.get('/api/dues', (req, res) => {
    res.json(db.dues);
  });

  app.post('/api/dues', (req, res) => {
    const { memberId, expectedAmount, dueDate } = req.body;

    if (!memberId || !expectedAmount || !dueDate) {
      return res.status(400).json({ error: 'Missing memberId, expectedAmount or dueDate' });
    }

    const nextId = `DUE-${String(db.dues.length + 1).padStart(3, '0')}`;
    const newDue = {
      id: nextId,
      memberId,
      expectedAmount: Number(expectedAmount),
      paidAmount: 0,
      pendingAmount: Number(expectedAmount),
      dueDate,
      status: 'Pending' as const
    };

    db.dues.push(newDue);
    db.saveAll();

    res.status(201).json(newDue);
  });

  app.put('/api/dues/:id/pay', (req, res) => {
    const { id } = req.params;
    const { amount, time } = req.body;

    const index = db.dues.findIndex(d => d.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Due record not found' });
    }

    const due = db.dues[index];
    const payValue = Number(amount || due.pendingAmount);
    const newPaid = due.paidAmount + payValue;
    const newPending = Math.max(0, due.expectedAmount - newPaid);

    db.dues[index] = {
      ...due,
      paidAmount: newPaid,
      pendingAmount: newPending,
      status: newPending === 0 ? 'Paid' : due.status
    };

    const now = new Date();
    const defaultTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    // Log this transaction as an income group collection
    const nextTxId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
    db.transactions.push({
      id: nextTxId,
      type: 'Income',
      category: 'Member Dues Collection',
      amount: payValue,
      date: now.toISOString().split('T')[0],
      description: `Bachat Gat due recovery payment for member ${due.memberId}`,
      time: time || defaultTime
    });

    db.saveAll();
    res.json(db.dues[index]);
  });

  // ================= LOAN MANAGEMENT =================
  app.get('/api/loans', (req, res) => {
    res.json(db.loans);
  });

  app.post('/api/loans', (req, res) => {
    const { memberId, loanAmount, interestRate, issueDate, dueDate } = req.body;

    if (!memberId || !loanAmount || !interestRate || !dueDate) {
      return res.status(400).json({ error: 'Missing loan fields: memberId, loanAmount, interestRate, or dueDate' });
    }

    const nextId = `LON-${String(db.loans.length + 1).padStart(3, '0')}`;
    const newLoan = {
      id: nextId,
      memberId,
      loanAmount: Number(loanAmount),
      interestRate: Number(interestRate),
      issueDate: issueDate || new Date().toISOString().split('T')[0],
      dueDate,
      repayHistory: [],
      status: 'Active' as const
    };

    db.loans.push(newLoan);

    // Record disbursement as a fund expense
    const nextTxId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
    db.transactions.push({
      id: nextTxId,
      type: 'Expense',
      category: 'Loan Disbursement',
      amount: Number(loanAmount),
      date: new Date().toISOString().split('T')[0],
      description: `Disbursed micro-capital Loan ${nextId} to member ${memberId}`
    });

    db.saveAll();
    res.status(201).json(newLoan);
  });

  app.post('/api/loans/:id/repay', (req, res) => {
    const { id } = req.params;
    const { amount, markAsPaid, time } = req.body;

    if (!amount) {
      return res.status(400).json({ error: 'Repayment amount is required' });
    }

    const index = db.loans.findIndex(l => l.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Loan not found' });
    }

    const now = new Date();
    const defaultTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const loan = db.loans[index];
    const repayItemId = `REP-${String(loan.repayHistory.length + 1).padStart(2, '0')}`;
    
    const newRepayHistory = [
      ...loan.repayHistory,
      {
        id: repayItemId,
        date: now.toISOString().split('T')[0],
        amount: Number(amount),
        time: time || defaultTime
      }
    ];

    // Calculate total paid so far
    const totalRepaidVal = newRepayHistory.reduce((sum, r) => sum + r.amount, 0);
    // Standard rule: If marked as fully paid or if repayment exceeds loan principal + interest estimates, change status
    const status = (markAsPaid || totalRepaidVal >= loan.loanAmount) ? 'Paid' : loan.status;

    db.loans[index] = {
      ...loan,
      repayHistory: newRepayHistory,
      status: status
    };

    // Log this transaction as loan repayment income
    const nextTxId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
    db.transactions.push({
      id: nextTxId,
      type: 'Income',
      category: 'Loan Repayment',
      amount: Number(amount),
      date: now.toISOString().split('T')[0],
      description: `Received repayment on Loan ${loan.id} from member ${loan.memberId}`,
      time: time || defaultTime
    });

    db.saveAll();
    res.json(db.loans[index]);
  });

  // ================= INCOME & EXPENSE MANAGEMENT =================
  app.get('/api/transactions', (req, res) => {
    res.json(db.transactions);
  });

  app.post('/api/transactions', (req, res) => {
    const { type, category, amount, description, date, time } = req.body;

    if (!type || !category || !amount) {
      return res.status(400).json({ error: 'Missing transaction type, category, or amount' });
    }

    const now = new Date();
    const defaultTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const nextId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
    const newTx = {
      id: nextId,
      type,
      category,
      amount: Number(amount),
      date: date || now.toISOString().split('T')[0],
      description: description || '',
      time: time || defaultTime
    };

    db.transactions.push(newTx);
    db.saveAll();

    res.status(201).json(newTx);
  });

  // ================= FUND ROTATION / CYCLE MANAGEMENT =================
  app.get('/api/cycles', (req, res) => {
    res.json(db.cycles);
  });

  app.post('/api/cycles', (req, res) => {
    const { cycleNumber, recipientId, amount, distributionDate, status } = req.body;

    if (!cycleNumber || !recipientId || !amount) {
      return res.status(400).json({ error: 'Missing core cycle fields: cycleNumber, recipientId, amount' });
    }

    const nextId = `CYC-${String(db.cycles.length + 1).padStart(3, '0')}`;
    const newCycle = {
      id: nextId,
      cycleNumber: Number(cycleNumber),
      recipientId,
      amount: Number(amount),
      distributionDate: distributionDate || new Date().toISOString().split('T')[0],
      status: status || 'Pending'
    };

    db.cycles.push(newCycle);

    // If distributed, record ledger expense transaction
    if (status === 'Distributed') {
      const nextTxId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
      db.transactions.push({
        id: nextTxId,
        type: 'Expense',
        category: 'Cycle Fund Rotation',
        amount: Number(amount),
        date: distributionDate || new Date().toISOString().split('T')[0],
        description: `Distributed rotational pool funds for Cycle ${cycleNumber} to Member ${recipientId}`
      });
    }

    db.saveAll();
    res.status(201).json(newCycle);
  });

  app.put('/api/cycles/:id', (req, res) => {
    const { id } = req.params;
    const { status, distributionDate } = req.body;

    const index = db.cycles.findIndex(c => c.id === id);
    if (index === -1) {
      return res.status(404).json({ error: 'Rotation cycle record not found' });
    }

    const oldStatus = db.cycles[index].status;
    db.cycles[index] = {
      ...db.cycles[index],
      status: status || db.cycles[index].status,
      distributionDate: distributionDate || db.cycles[index].distributionDate
    };

    // If status changes to Distributed, log a ledger expense
    if (oldStatus === 'Pending' && status === 'Distributed') {
      const nextTxId = `TXN-${String(db.transactions.length + 1).padStart(3, '0')}`;
      db.transactions.push({
        id: nextTxId,
        type: 'Expense',
        category: 'Cycle Fund Rotation',
        amount: db.cycles[index].amount,
        date: new Date().toISOString().split('T')[0],
        description: `Distributed rotational pool funds for Cycle ${db.cycles[index].cycleNumber} to Member ${db.cycles[index].recipientId}`
      });
    }

    db.saveAll();
    res.json(db.cycles[index]);
  });

  // ================= NOTIFICATIONS MANAGEMENT =================
  app.get('/api/notifications', (req, res) => {
    res.json(db.notifications);
  });

  app.post('/api/notifications/send', (req, res) => {
    const { memberId, type, channel, message } = req.body;

    if (!memberId || !type || !channel || !message) {
      return res.status(400).json({ error: 'Missing mandatory notification details' });
    }

    const nextId = `NOT-${String(db.notifications.length + 1).padStart(3, '0')}`;
    const newLog = {
      id: nextId,
      memberId,
      type,
      channel,
      message,
      sentAt: new Date().toISOString().replace('T', ' ').substring(0, 19),
      status: 'Sent' as const
    };

    db.notifications.push(newLog);
    db.saveAll();
    res.status(201).json({ success: true, log: newLog });
  });

  // ================= AI ADVOCACY ENDPOINTS =================
  
  // 9. AI Member Assessment
  app.get('/api/ai/member-assessment/:memberId', async (req, res) => {
    try {
      const { memberId } = req.params;
      const member = db.members.find(m => m.id === memberId);
      if (!member) return res.status(404).json({ error: 'Member not found' });

      const appraisal = await assessMemberAI(member, db);
      res.json(appraisal);
    } catch (err: any) {
      console.warn("Outer Assessment Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Member Assessment failure: ' + err.message });
    }
  });

  // 10. AI Defaulter Risk Prediction
  app.get('/api/ai/defaulter-prediction/:memberId', async (req, res) => {
    try {
      const { memberId } = req.params;
      const member = db.members.find(m => m.id === memberId);
      if (!member) return res.status(404).json({ error: 'Member not found' });

      const prediction = await predictDefaulterAI(member, db);
      res.json(prediction);
    } catch (err: any) {
      console.warn("Outer Prediction Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Prediction failure: ' + err.message });
    }
  });

  // 11. AI Cycle Recipient Recommendation
  app.get('/api/ai/cycle-recommendation', async (req, res) => {
    try {
      if (db.members.length === 0) {
        return res.status(400).json({ error: 'No member records found to run analysis.' });
      }
      const recommendation = await recommendCycleAI(db.members, db);
      res.json(recommendation);
    } catch (err: any) {
      console.warn("Outer Cycle Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Cycle Recipient analysis failed: ' + err.message });
    }
  });

  // 12. AI Business Recommendations
  app.get('/api/ai/business-suggestions/:memberId', async (req, res) => {
    try {
      const { memberId } = req.params;
      const member = db.members.find(m => m.id === memberId);
      if (!member) return res.status(404).json({ error: 'Member not found' });

      const suggestions = await suggestBusinessAI(member);
      res.json(suggestions);
    } catch (err: any) {
      console.warn("Outer Business Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Business suggestions failed: ' + err.message });
    }
  });

  // 13. Government Scheme Recommendations
  app.get('/api/ai/scheme-recommendations/:memberId', async (req, res) => {
    try {
      const { memberId } = req.params;
      const member = db.members.find(m => m.id === memberId);
      if (!member) return res.status(404).json({ error: 'Member not found' });

      const schemes = await recommendSchemesAI(member);
      res.json(schemes);
    } catch (err: any) {
      console.warn("Outer Scheme Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Government Scheme recommendations failed: ' + err.message });
    }
  });

  // 14. Multilingual AI Chatbot Assistant
  app.post('/api/ai/chatbot', async (req, res) => {
    try {
      const { history, message, language } = req.body;
      if (!message) return res.status(400).json({ error: 'Message payload is required' });

      const reply = await chatbotAI(
        history || [], 
        message, 
        db, 
        language || 'English'
      );
      res.json({ reply });
    } catch (err: any) {
      console.warn("Outer Chatbot Route: Handled exception", err.message);
      res.status(500).json({ error: 'AI Chatbot connection issue: ' + err.message });
    }
  });


  // ================= VITE ASSET CLIENT-SIDE SERVER FALLBACK =================

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`===============================================`);
    console.log(` SHAKTISETU AI - BACHAT GAT MS IS RUNNING!     `);
    console.log(` Web Dev URL: http://localhost:${PORT}          `);
    console.log(` Status: Server initialization complete         `);
    console.log(`===============================================`);
  });
}

startServer();
