require('dotenv').config();
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: process.env.EMAIL_PORT,
    secure: true,
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
    tls: {
      rejectUnauthorized: false,
    },
    family: 4, // Force IPv4
});

// Base Send Function
const sendEmail = async ({ to, subject, html }) => {
  const mailOptions = {
    from: process.env.EMAIL_FROM,
    to,
    subject,
    html,
  };
  await transporter.sendMail(mailOptions);
};

// Welcome & Verification Email
const sendVerificationEmail = async (user, verificationToken) => {
  const verificationUrl = `${process.env.CLIENT_URL}/verify-email/${verificationToken}`;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; background: #f4f4f4; margin: 0; padding: 0; }
        .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 10px; overflow: hidden; }
        .header { background: #1a1a2e; padding: 30px; text-align: center; }
        .header h1 { color: #00d4ff; margin: 0; font-size: 28px; letter-spacing: 2px; }
        .header p { color: #ffffff; margin: 5px 0 0; font-size: 13px; letter-spacing: 1px; }
        .body { padding: 40px 30px; }
        .body h2 { color: #1a1a2e; }
        .body p { color: #555; line-height: 1.6; }
        .btn { display: inline-block; margin: 25px 0; padding: 14px 32px; background: #00d4ff; color: #1a1a2e; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 15px; }
        .account-box { background: #f0f9ff; border-left: 4px solid #00d4ff; padding: 15px 20px; margin: 20px 0; border-radius: 4px; }
        .account-box p { margin: 5px 0; color: #333; font-size: 14px; }
        .account-box strong { color: #1a1a2e; font-size: 18px; letter-spacing: 2px; }
        .footer { background: #f4f4f4; padding: 20px; text-align: center; }
        .footer p { color: #999; font-size: 12px; margin: 0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>VelociFi</h1>
          <p>Speed of Money</p>
        </div>
        <div class="body">
          <h2>Welcome, ${user.firstName}! 🎉</h2>
          <p>Thank you for joining VelociFi. You are one step away from experiencing the future of fast, borderless payments.</p>
          <p>Your VelociFi account has been created successfully. Here are your account details:</p>
          <div class="account-box">
            <p>Account Name</p>
            <strong>${user.firstName} ${user.lastName}</strong>
            <p style="margin-top:10px;">Account Number</p>
            <strong>${user.accountNumber}</strong>
          </div>
          <p>Please verify your email address to activate your account and start transacting:</p>
          <a href="${verificationUrl}" class="btn">Verify My Email</a>
          <p>This link expires in <strong>24 hours</strong>.</p>
          <p>If you did not create a VelociFi account, please ignore this email.</p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} VelociFi. All rights reserved.</p>
          <p>Speed of Money 🚀</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail({
    to: user.email,
    subject: 'Welcome to VelociFi — Verify Your Email',
    html,
  });
};

// Password Reset Email
const sendPasswordResetEmail = async (user, resetToken) => {
  const resetUrl = `${process.env.CLIENT_URL}/reset-password/${resetToken}`;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; background: #f4f4f4; margin: 0; padding: 0; }
        .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 10px; overflow: hidden; }
        .header { background: #1a1a2e; padding: 30px; text-align: center; }
        .header h1 { color: #00d4ff; margin: 0; font-size: 28px; letter-spacing: 2px; }
        .body { padding: 40px 30px; }
        .body p { color: #555; line-height: 1.6; }
        .btn { display: inline-block; margin: 25px 0; padding: 14px 32px; background: #ff4757; color: white; text-decoration: none; border-radius: 6px; font-weight: bold; font-size: 15px; }
        .warning { background: #fff3cd; border-left: 4px solid #ffc107; padding: 15px 20px; margin: 20px 0; border-radius: 4px; }
        .warning p { color: #856404; margin: 0; font-size: 14px; }
        .footer { background: #f4f4f4; padding: 20px; text-align: center; }
        .footer p { color: #999; font-size: 12px; margin: 0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>VelociFi</h1>
        </div>
        <div class="body">
          <h2 style="color:#1a1a2e;">Password Reset Request</h2>
          <p>Hi ${user.firstName},</p>
          <p>We received a request to reset your VelociFi password. Click the button below to set a new password:</p>
          <a href="${resetUrl}" class="btn">Reset My Password</a>
          <div class="warning">
            <p>⚠️ This link expires in <strong>10 minutes</strong>. If you did not request a password reset, please contact VelociFi support immediately.</p>
          </div>
          <p>For your security, never share this link with anyone.</p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} VelociFi. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail({
    to: user.email,
    subject: 'VelociFi — Password Reset Request',
    html,
  });
};

// Alias Change Notification
const sendAliasChangeNotification = async (oldContact, newContact, firstName) => {
  // Notify old contact
  await sendEmail({
    to: oldContact,
    subject: 'VelociFi — Transfer Alias Removed',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:40px auto;background:white;border-radius:10px;overflow:hidden;">
        <div style="background:#1a1a2e;padding:30px;text-align:center;">
          <h1 style="color:#00d4ff;margin:0;letter-spacing:2px;">VelociFi</h1>
        </div>
        <div style="padding:40px 30px;">
          <p style="color:#555;">Hi ${firstName},</p>
          <p style="color:#555;">This email address has been <strong>removed</strong> as a VelociFi transfer alias. No one can send money to your account using this address anymore.</p>
          <p style="color:#555;">If you did not make this change, please contact VelociFi support immediately.</p>
        </div>
      </div>
    `,
  });

  // Notify new contact
  await sendEmail({
    to: newContact,
    subject: 'VelociFi — New Transfer Alias Activated',
    html: `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:40px auto;background:white;border-radius:10px;overflow:hidden;">
        <div style="background:#1a1a2e;padding:30px;text-align:center;">
          <h1 style="color:#00d4ff;margin:0;letter-spacing:2px;">VelociFi</h1>
        </div>
        <div style="padding:40px 30px;">
          <p style="color:#555;">Hi ${firstName},</p>
          <p style="color:#555;">This email address has been <strong>activated</strong> as your VelociFi transfer alias. People can now send money to your account using this address.</p>
        </div>
      </div>
    `,
  });
};

// Transaction Alert Email
const sendTransactionAlert = async (user, transaction) => {
  const isCredit = transaction.type === 'credit';

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; background: #f4f4f4; margin: 0; padding: 0; }
        .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 10px; overflow: hidden; }
        .header { background: #1a1a2e; padding: 30px; text-align: center; }
        .header h1 { color: #00d4ff; margin: 0; font-size: 28px; letter-spacing: 2px; }
        .body { padding: 40px 30px; }
        .amount { font-size: 32px; font-weight: bold; color: ${isCredit ? '#00b894' : '#ff4757'}; text-align: center; margin: 20px 0; }
        .badge { display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: bold; background: ${isCredit ? '#d4edda' : '#f8d7da'}; color: ${isCredit ? '#155724' : '#721c24'}; }
        .details { background: #f8f9fa; border-radius: 8px; padding: 20px; margin: 20px 0; }
        .details table { width: 100%; border-collapse: collapse; }
        .details td { padding: 8px 0; color: #555; font-size: 14px; }
        .details td:last-child { text-align: right; font-weight: bold; color: #1a1a2e; }
        .footer { background: #f4f4f4; padding: 20px; text-align: center; }
        .footer p { color: #999; font-size: 12px; margin: 0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>VelociFi</h1>
        </div>
        <div class="body">
          <p>Hi ${user.firstName},</p>
          <span class="badge">${isCredit ? '💚 CREDIT' : '🔴 DEBIT'}</span>
          <div class="amount">
            ${isCredit ? '+' : '-'}${transaction.currency} ${Number(transaction.amount).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div class="details">
            <table>
              <tr><td>Description</td><td>${transaction.description}</td></tr>
              <tr><td>Reference</td><td>${transaction.reference}</td></tr>
              <tr><td>Date</td><td>${transaction.createdAt ? new Date(transaction.createdAt).toLocaleString('en-NG') : new Date().toLocaleString('en-NG')}</td></tr>
              <tr><td>Balance After</td><td>${transaction.currency} ${Number(transaction.balanceAfter).toLocaleString()}</td></tr>
            </table>
          </div>
          <p style="color:#999;font-size:13px;">If you did not authorize this transaction, please contact VelociFi support immediately.</p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} VelociFi. All rights reserved.</p>
          <p>Speed of Money 🚀</p>
        </div>
      </div>
    </body>
    </html>
  `;

  await sendEmail({
    to: user.email,
    subject: `VelociFi — ${isCredit ? 'Credit' : 'Debit'} Alert: ${transaction.currency} ${Number(transaction.amount).toLocaleString()}`,
    html,
  });
};

module.exports = {
  sendVerificationEmail,
  sendPasswordResetEmail,
  sendAliasChangeNotification,
  sendTransactionAlert,
};