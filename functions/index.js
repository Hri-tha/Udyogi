// C:\Users\hktha\Udyogi\functions\index.js - SECURE VERSION (Resend + Firebase secret + OTP rate limiting)
const crypto = require('crypto');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const { Resend } = require('resend');
exports.udyogiChat = require('./groqChat').udyogiChat;

// Set global options for Node.js 20
setGlobalOptions({
  region: 'asia-south1',
  memory: '256MiB',
  timeoutSeconds: 60,
  nodeVersion: '20'
});

// Initialize Firebase Admin
admin.initializeApp();
const db = admin.firestore();

// ================== EMAIL CONFIG (RESEND) ==================
// The API key lives in Firebase Secret Manager, NOT in code.
// Set it with: firebase functions:secrets:set RESEND_API_KEY
const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

// Must be an address on your verified Resend domain (udyogiapp.in)
const EMAIL_FROM = 'Udyogi <noreply@udyogiapp.in>';
// Where user replies go + shown as help contact inside the email
const SUPPORT_EMAIL = 'udyogitechnology@gmail.com';

// ================== OTP SETTINGS ==================
const OTP_EXPIRY_MS = 5 * 60 * 1000;          // OTP valid for 5 minutes
const OTP_COOLDOWN_MS = 60 * 1000;            // min gap between OTP requests per email
const OTP_MAX_PER_HOUR = 5;                   // max OTP requests per email per hour
const OTP_WINDOW_MS = 60 * 60 * 1000;

// Initialize Resend client lazily (the secret is only available at runtime)
let resendClient;

const getResend = () => {
  if (resendClient) return resendClient;
  resendClient = new Resend(RESEND_API_KEY.value());
  console.log('Resend client initialized');
  return resendClient;
};

// ================== HELPERS ==================
const isValidEmail = (email) =>
  email.length <= 254 && /^[^\s@\/]+@[^\s@\/]+\.[^\s@\/]+$/.test(email);

const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

const buildOtpEmailHtml = (otp) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
    <div style="background: linear-gradient(135deg, #007AFF, #34C759); padding: 30px; border-radius: 15px 15px 0 0; text-align: center;">
      <h1 style="color: white; margin: 0; font-size: 28px;">Udyogi</h1>
      <p style="color: rgba(255,255,255,0.9); margin: 10px 0 0 0;">Verification Code</p>
    </div>
    <div style="background: #f8f9fa; padding: 40px; border-radius: 0 0 15px 15px;">
      <p style="color: #333; font-size: 16px; line-height: 1.6;">Your verification code is:</p>
      <div style="background: white; padding: 25px; border-radius: 12px; border: 2px solid #e0e0e0; text-align: center; margin: 25px 0;">
        <h2 style="font-size: 42px; letter-spacing: 8px; color: #007AFF; margin: 0; font-weight: bold;">${otp}</h2>
      </div>
      <p style="color: #666; font-size: 14px; line-height: 1.6;">
        This code will expire in <strong>5 minutes</strong>.<br>
        If you didn't request this code, please ignore this email.
      </p>
      <div style="margin-top: 30px; padding-top: 20px; border-top: 1px solid #e0e0e0;">
        <p style="color: #999; font-size: 12px; text-align: center;">
          Udyogi - Connecting Workers with Employers<br>
          Need help? Contact us at ${SUPPORT_EMAIL}
        </p>
      </div>
    </div>
  </div>
`;

// Limits how often OTPs can be requested for one email (cooldown + hourly cap)
const enforceOtpRateLimit = async (email) => {
  const ref = db.collection('otp_limits').doc(email);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const now = Date.now();

    let data = snap.exists
      ? snap.data()
      : { windowStart: now, count: 0, lastSentAt: 0 };

    // Start a fresh hourly window if the old one is over
    if (now - data.windowStart > OTP_WINDOW_MS) {
      data = { windowStart: now, count: 0, lastSentAt: data.lastSentAt || 0 };
    }

    if (now - data.lastSentAt < OTP_COOLDOWN_MS) {
      throw new HttpsError(
        'resource-exhausted',
        'Please wait a minute before requesting another code.'
      );
    }

    if (data.count >= OTP_MAX_PER_HOUR) {
      throw new HttpsError(
        'resource-exhausted',
        'Too many code requests. Please try again later.'
      );
    }

    tx.set(ref, {
      windowStart: data.windowStart,
      count: data.count + 1,
      lastSentAt: now
    });
  });
};

// Creates an OTP, stores it, and emails it. Used by send and resend.
const issueOtp = async (email) => {
  await enforceOtpRateLimit(email);

  const otp = generateOtp();

  await db.collection('otp').doc(email).set({
    otp,
    expiresAt: Date.now() + OTP_EXPIRY_MS,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    attempts: 0
  });

  try {
    // Resend does NOT throw on failure - it returns { data, error }
    const { data, error } = await getResend().emails.send({
      from: EMAIL_FROM,
      to: [email],
      replyTo: SUPPORT_EMAIL,
      subject: 'Your Udyogi Verification Code',
      html: buildOtpEmailHtml(otp)
    });

    if (error) {
      throw new Error(`${error.name || 'ResendError'}: ${error.message}`);
    }

    console.log('OTP email sent via Resend. id:', data && data.id);
  } catch (emailError) {
    console.error('Email sending failed:', emailError.message);

    // Clean up OTP record so an unsent code can't be used
    await db.collection('otp').doc(email).delete();

    throw new HttpsError(
      'internal',
      'Failed to send email. Please check your email address and try again.'
    );
  }
};

// ================== SEND EMAIL OTP ==================
exports.sendEmailOTP = onCall(
  {
    secrets: [RESEND_API_KEY],
    memory: '256MiB',
    timeoutSeconds: 30
  },
  async (request) => {
    try {
      const email = String(request.data.email || '').trim().toLowerCase();

      console.log('📧 Backend received email:', email);

      if (!isValidEmail(email)) {
        throw new HttpsError('invalid-argument', 'Invalid email address');
      }

      await issueOtp(email);

      return {
        success: true,
        message: 'OTP sent to your email',
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('❌ Send OTP function error:', error);

      // Keep specific errors (invalid email, rate limit, send failure) visible to the app
      if (error instanceof HttpsError) throw error;

      throw new HttpsError(
        'internal',
        'An unexpected error occurred. Please try again.'
      );
    }
  }
);

// ================== VERIFY EMAIL OTP ==================
exports.verifyEmailOTP = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30
  },
  async (request) => {
    try {
      const email = String(request.data.email || '').trim().toLowerCase();
      const otp = String(request.data.otp || '').trim();
      const userType = request.data.userType || 'worker';

      console.log('🔐 Verifying OTP for:', { email, userType });

      // Validate inputs
      if (!email || !otp || !isValidEmail(email)) {
        throw new HttpsError(
          'invalid-argument',
          'Email and OTP are required'
        );
      }

      // Get OTP record
      const otpDoc = await db.collection('otp').doc(email).get();

      if (!otpDoc.exists) {
        throw new HttpsError(
          'not-found',
          'OTP not found or expired. Please request a new OTP.'
        );
      }

      const record = otpDoc.data();

      // Check expiration
      if (Date.now() > record.expiresAt) {
        await otpDoc.ref.delete();
        throw new HttpsError(
          'deadline-exceeded',
          'OTP has expired. Please request a new OTP.'
        );
      }

      // Check attempts
      if (record.attempts >= 5) {
        await otpDoc.ref.delete();
        throw new HttpsError(
          'permission-denied',
          'Too many failed attempts. Please request a new OTP.'
        );
      }

      // Verify OTP
      if (record.otp !== otp) {
        await otpDoc.ref.update({
          attempts: admin.firestore.FieldValue.increment(1)
        });

        throw new HttpsError(
          'unauthenticated',
          'Invalid OTP. Please try again.'
        );
      }

      // OTP verified successfully - delete it
      await otpDoc.ref.delete();

      let user;
      let isNewUser = false;

      try {
        // Try to get existing user by email
        user = await admin.auth().getUserByEmail(email);
        console.log('✅ Existing user found:', user.uid);
      } catch (error) {
        if (error.code === 'auth/user-not-found') {
          // Create new user
          isNewUser = true;
          try {
            user = await admin.auth().createUser({
              email: email,
              emailVerified: true,
              displayName: `User-${email.split('@')[0]}`,
            });
            console.log('🆕 New user created:', user.uid);
          } catch (createError) {
            console.error('❌ User creation failed:', createError);
            throw new HttpsError(
              'internal',
              'Failed to create user account. Please try again.'
            );
          }
        } else {
          console.error('❌ Get user error:', error);
          throw new HttpsError(
            'internal',
            'Failed to verify user. Please try again.'
          );
        }
      }

      // Get or create user document in Firestore
      const userDocRef = db.collection('users').doc(user.uid);
      const userDoc = await userDocRef.get();

      let needsProfile = true;

      if (!userDoc.exists) {
        await userDocRef.set({
          email: email,
          userType: userType,
          profileComplete: false,
          emailVerified: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        console.log('📄 New user document created');
      } else {
        const userData = userDoc.data();
        needsProfile = !userData.profileComplete;

        await userDocRef.update({
          userType: userType,
          lastLogin: admin.firestore.FieldValue.serverTimestamp(),
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        console.log('📄 Existing user document updated');
      }

      // Generate custom token for authentication
      let customToken;
      try {
        customToken = await admin.auth().createCustomToken(user.uid);
        console.log('🔑 Custom token generated');
      } catch (tokenError) {
        console.error('❌ Token generation failed:', tokenError);
        throw new HttpsError(
          'internal',
          'Failed to generate authentication token'
        );
      }

      console.log('✅ OTP verification successful for user:', user.uid);

      return {
        success: true,
        verified: true,
        uid: user.uid,
        email: email,
        userType: userType,
        customToken: customToken,
        isNewUser: isNewUser,
        emailVerified: true,
        needsProfile: needsProfile,
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('❌ Verify OTP function error:', error);

      if (error instanceof HttpsError) throw error;

      throw new HttpsError(
        'internal',
        'An unexpected error occurred. Please try again.'
      );
    }
  }
);

// ================== GOOGLE SIGN-IN ==================
exports.handleGoogleSignIn = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 30
  },
  async (request) => {
    try {
      const { idToken, userType } = request.data;

      if (!idToken) {
        throw new HttpsError('invalid-argument', 'ID token is required');
      }

      console.log('🔐 Processing Google sign-in for userType:', userType);

      // Verify Google ID token
      let decodedToken;
      try {
        decodedToken = await admin.auth().verifyIdToken(idToken);
      } catch (authError) {
        console.error('❌ Google token verification failed:', authError);
        throw new HttpsError(
          'unauthenticated',
          'Invalid Google token. Please try signing in again.'
        );
      }

      const uid = decodedToken.uid;
      const email = decodedToken.email;
      const name = decodedToken.name || email.split('@')[0];
      const phoneNumber = decodedToken.phone_number || '';

      console.log('✅ Google sign-in verified:', { email, uid, name });

      // Get or create user in Firestore
      const userDocRef = db.collection('users').doc(uid);
      const userDoc = await userDocRef.get();

      let isNewUser = false;
      let needsProfile = true;

      if (!userDoc.exists) {
        isNewUser = true;
        await userDocRef.set({
          email: email,
          phoneNumber: phoneNumber,
          name: name,
          userType: userType,
          profileComplete: false,
          emailVerified: true,
          googleSignIn: true,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          lastLogin: admin.firestore.FieldValue.serverTimestamp(),
        });
        console.log('🆕 New Google user created in Firestore');
      } else {
        const existingData = userDoc.data();
        needsProfile = !existingData.profileComplete;

        await userDocRef.update({
          lastLogin: admin.firestore.FieldValue.serverTimestamp(),
          userType: userType,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        console.log('📄 Existing Google user updated');
      }

      // Generate custom token
      let customToken;
      try {
        customToken = await admin.auth().createCustomToken(uid);
      } catch (tokenError) {
        console.error('❌ Token generation failed for Google user:', tokenError);
        throw new HttpsError(
          'internal',
          'Failed to generate authentication token'
        );
      }

      console.log('✅ Google sign-in successful for:', email);

      return {
        success: true,
        uid: uid,
        email: email,
        phoneNumber: phoneNumber,
        name: name,
        userType: userType,
        customToken: customToken,
        isNewUser: isNewUser,
        needsProfile: needsProfile,
        emailVerified: true,
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('❌ Google Sign-in function error:', error);

      if (error instanceof HttpsError) throw error;

      throw new HttpsError(
        'internal',
        'Google sign-in failed. Please try again.'
      );
    }
  }
);

// ================== RESEND OTP ==================
exports.resendEmailOTP = onCall(
  {
    secrets: [RESEND_API_KEY],
    memory: '256MiB',
    timeoutSeconds: 30
  },
  async (request) => {
    try {
      const email = String(request.data.email || '').trim().toLowerCase();

      console.log('🔄 Resending OTP to:', email);

      if (!email || !isValidEmail(email)) {
        throw new HttpsError('invalid-argument', 'A valid email is required');
      }

      // issueOtp overwrites any existing OTP and enforces the rate limit
      await issueOtp(email);

      return {
        success: true,
        message: 'New OTP sent successfully',
        timestamp: Date.now()
      };
    } catch (error) {
      console.error('❌ Resend OTP failed:', error);

      if (error instanceof HttpsError) throw error;

      throw new HttpsError(
        'internal',
        'Failed to resend OTP. Please try again.'
      );
    }
  }
);

// ================== CHECK EMAIL STATUS ==================
exports.checkEmailStatus = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 10
  },
  async (request) => {
    const email = String(request.data.email || '').trim().toLowerCase();

    if (!email) {
      throw new HttpsError('invalid-argument', 'Email is required');
    }

    try {
      // Check if email exists in Firebase Auth
      await admin.auth().getUserByEmail(email);
      return {
        success: true,
        emailExists: true,
        message: 'Email is already registered'
      };
    } catch (error) {
      if (error.code === 'auth/user-not-found') {
        return {
          success: true,
          emailExists: false,
          message: 'Email is available'
        };
      }
      throw new HttpsError('internal', 'Failed to check email status');
    }
  }
);

// ================== DELETE EXPIRED OTPS ==================
exports.deleteExpiredOTPs = onSchedule(
  {
    schedule: 'every 5 minutes',
    memory: '128MiB',
    timeoutSeconds: 60
  },
  async () => {
    try {
      const now = Date.now();

      // Expired OTP codes
      const expiredOTPs = await db.collection('otp')
        .where('expiresAt', '<', now)
        .get();

      // Rate-limit records that are no longer needed (older than 1 hour)
      const oldLimits = await db.collection('otp_limits')
        .where('lastSentAt', '<', now - OTP_WINDOW_MS)
        .get();

      const deletePromises = [];
      expiredOTPs.forEach(doc => deletePromises.push(doc.ref.delete()));
      oldLimits.forEach(doc => deletePromises.push(doc.ref.delete()));

      await Promise.all(deletePromises);
      console.log(
        `🧹 Deleted ${expiredOTPs.size} expired OTPs and ${oldLimits.size} old rate-limit records`
      );
      return null;
    } catch (error) {
      console.error('Error deleting expired OTPs:', error);
      return null;
    }
  }
);