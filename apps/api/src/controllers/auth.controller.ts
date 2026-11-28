import { Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AccountStatus } from '@gtour/shared-types';
import User from '../models/User';
import AuthTokenModel from '../models/AuthToken';
import Profile from '../models/Profile';
import { z } from 'zod';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  updateUserSchema,
  verifyEmailSchema,
} from '@gtour/validation';
import {
  consumeAuthToken,
  sendPasswordResetEmail,
  sendVerificationEmail,
  sendWelcomeNotice,
} from '../services/notification/accountEmail.service';
import { notify } from '../services/notification/notify.service';
import { NotificationType } from '@gtour/shared-types';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiError } from '../utils/ApiError';

export const register = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const validatedData = registerSchema.parse(req.body) as {
      email: string;
      password: string;
      name: string;
      phone?: string;
      role?: string;
    };

    // Check if user already exists
    const existingUser = await User.findOne({ email: validatedData.email });
    if (existingUser) {
      throw new ApiError('User with this email already exists', 409, 'USER_EXISTS');
    }

    // Hash password
    const password_hash = await bcrypt.hash(validatedData.password, 10);

    // Self-registered accounts start pending until the emailed link is opened.
    // `account_status` is never read from the request body: the schema strips it.
    const user = await User.create({
      email: validatedData.email,
      password_hash,
      name: validatedData.name,
      phone: validatedData.phone,
      role: validatedData.role,
      account_status: AccountStatus.PENDING_VERIFICATION,
    });

    // Create profile
    await Profile.create({
      user_id: user._id,
    });

    // A verification mail failure must not fail signup: the account exists and the
    // traveller can request another link from the sign-in page.
    await sendVerificationEmail({ _id: user._id, email: user.email, name: user.name });

    // No session is issued yet: an unverified account cannot sign in.
    res.status(201).json({
      success: true,
      data: {
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          role: user.role,
          account_status: user.account_status,
        },
        requires_verification: true,
        message: 'Check your inbox for a link to verify your email address.',
      },
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    const validatedData = loginSchema.parse(req.body) as {
      email: string;
      password: string;
    };

    // Find user
    const user = await User.findOne({ email: validatedData.email });
    if (!user) {
      throw new ApiError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    // Verify password before disclosing account state, so an attacker cannot use
    // the error code to enumerate which addresses are registered.
    const isPasswordValid = await bcrypt.compare(validatedData.password, user.password_hash);
    if (!isPasswordValid) {
      throw new ApiError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    if (user.account_status === AccountStatus.PENDING_VERIFICATION) {
      throw new ApiError(
        'Verify your email address before signing in. Check your inbox for the link.',
        403,
        'ACCOUNT_NOT_VERIFIED',
      );
    }

    if (user.account_status !== AccountStatus.ACTIVE) {
      throw new ApiError('Account is not active', 403, 'ACCOUNT_NOT_ACTIVE');
    }

    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
      throw new ApiError('JWT secret is not configured', 500, 'JWT_SECRET_MISSING');
    }

    // Generate token
    const token = jwt.sign({ userId: user._id, role: user.role }, jwtSecret, { expiresIn: '7d' });

    res.json({
      success: true,
      data: {
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          role: user.role,
          account_status: user.account_status,
        },
        token,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * `POST /auth/verify-email` — burn the emailed token and activate the account.
 *
 * The token is single-use and hashed at rest, so a leaked database row cannot be
 * replayed. A stale pending account is activated on success and greeted.
 */
export const verifyEmail = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { token } = verifyEmailSchema.parse(req.body) as { token: string };

    const consumed = await consumeAuthToken(token, 'email_verification');
    if (!consumed.ok) {
      throw new ApiError(
        'This verification link is invalid or has expired. Request a new one.',
        400,
        'INVALID_VERIFICATION_TOKEN',
      );
    }

    const user = await User.findById(consumed.userId);
    if (!user) {
      throw new ApiError('Account not found', 404, 'USER_NOT_FOUND');
    }

    if (user.account_status !== AccountStatus.ACTIVE) {
      user.account_status = AccountStatus.ACTIVE;
      await user.save();
    }

    await sendWelcomeNotice({
      _id: user._id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    res.json({
      success: true,
      data: {
        verified: true,
        email: user.email,
        message: 'Your email address is verified. You can sign in now.',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * `POST /auth/resend-verification` — issue a fresh link for a pending account.
 *
 * Always answers 200 so the endpoint cannot be used to discover which addresses
 * have accounts; a new token is only minted when one is actually needed.
 */
export const resendVerification = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { email } = resendVerificationSchema.parse(req.body) as { email: string };
    const user = await User.findOne({ email: email.toLowerCase() });

    if (user && user.account_status === AccountStatus.PENDING_VERIFICATION) {
      await sendVerificationEmail({ _id: user._id, email: user.email, name: user.name });
    }

    res.json({
      success: true,
      message: 'If that address needs verification, a new link is on its way.',
    });
  } catch (error) {
    next(error);
  }
};

/** `POST /auth/forgot-password` — always generic, never reveals account existence. */
export const forgotPassword = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body) as { email: string };
    const user = await User.findOne({ email: email.toLowerCase() });

    // A suspended account should not be able to reset its way back in.
    if (user && user.account_status !== AccountStatus.SUSPENDED) {
      await sendPasswordResetEmail({ _id: user._id, email: user.email, name: user.name });
    }

    res.json({
      success: true,
      message: 'If that address has an account, a reset link is on its way.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * `POST /auth/reset-password` — set a new password from a reset token.
 *
 * The token is single-use, and every other outstanding reset token for the
 * account is invalidated so a second link in an old inbox stops working.
 */
export const resetPassword = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body) as {
      token: string;
      password: string;
    };

    const consumed = await consumeAuthToken(token, 'password_reset');
    if (!consumed.ok) {
      throw new ApiError(
        'This reset link is invalid or has expired. Request a new one.',
        400,
        'INVALID_RESET_TOKEN',
      );
    }

    const user = await User.findById(consumed.userId);
    if (!user) {
      throw new ApiError('Account not found', 404, 'USER_NOT_FOUND');
    }

    user.password_hash = await bcrypt.hash(password, 10);

    // Proving control of the mailbox also proves the address, so a pending
    // account is activated here rather than being locked out forever.
    if (user.account_status === AccountStatus.PENDING_VERIFICATION) {
      user.account_status = AccountStatus.ACTIVE;
    }
    await user.save();

    await AuthTokenModel.deleteMany({
      user_id: user._id,
      type: 'password_reset',
      used_at: { $exists: false },
    });

    await notify({
      user_id: String(user._id),
      type: NotificationType.PASSWORD_RESET,
      title: 'Password changed',
      body: 'Your GTour password was reset. If this was not you, contact support immediately.',
      link: '/dashboard',
    });

    res.json({
      success: true,
      data: {
        email: user.email,
        message: 'Your password has been reset. You can sign in now.',
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getProfile = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      throw new ApiError('Not authenticated', 401, 'NOT_AUTHENTICATED');
    }

    const user = await User.findById(req.user.userId).select('-password_hash');
    const profile = await Profile.findOne({ user_id: req.user.userId });

    res.json({
      success: true,
      data: {
        // `id` mirrors the shape `/auth/login` returns so clients can treat both
        // responses identically; `_id` is kept for existing consumers.
        user: user ? { ...user.toObject(), id: String(user._id) } : null,
        profile,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      throw new ApiError('Not authenticated', 401, 'NOT_AUTHENTICATED');
    }

    const body = { ...(req.body as Record<string, unknown>) };
    if (body.profile_image === '') delete body.profile_image;
    if (body.date_of_birth === '') body.date_of_birth = '';

    const validatedData = updateUserSchema
      .extend({
        date_of_birth: updateUserSchema.shape.date_of_birth.or(z.literal('')).optional(),
      })
      .parse(body) as {
      name?: string;
      phone?: string;
      bio?: string;
      preferred_language?: string;
      travel_preferences?: string[];
      profile_image?: string;
      date_of_birth?: string;
      address?: string;
    };

    const userUpdates: Record<string, unknown> = {};
    if (validatedData.name !== undefined) userUpdates.name = validatedData.name;
    if (validatedData.phone !== undefined) userUpdates.phone = validatedData.phone;

    const profileUpdates: Record<string, unknown> = {};
    const profileUnsets: Record<string, 1> = {};
    if (validatedData.bio !== undefined) profileUpdates.bio = validatedData.bio;
    if (validatedData.preferred_language !== undefined)
      profileUpdates.preferred_language = validatedData.preferred_language;
    if (validatedData.travel_preferences !== undefined)
      profileUpdates.travel_preferences = validatedData.travel_preferences;
    if (validatedData.profile_image !== undefined) {
      profileUpdates.profile_image = validatedData.profile_image;
    }
    // allow explicit clear from raw body (removed before parse for URL validation)
    if ((req.body as Record<string, unknown>)?.profile_image === '') {
      delete profileUpdates.profile_image;
      profileUnsets.profile_image = 1;
    }
    if (validatedData.address !== undefined) profileUpdates.address = validatedData.address;
    if (validatedData.date_of_birth !== undefined) {
      if (validatedData.date_of_birth === '') {
        profileUnsets.date_of_birth = 1;
      } else {
        const dob = new Date(validatedData.date_of_birth);
        if (Number.isNaN(dob.getTime())) {
          throw new ApiError('Invalid date of birth', 400, 'VALIDATION_ERROR');
        }
        profileUpdates.date_of_birth = dob;
      }
    }

    let user = await User.findById(req.user.userId).select('-password_hash');
    if (!user) {
      throw new ApiError('User not found', 404, 'USER_NOT_FOUND');
    }

    if (Object.keys(userUpdates).length > 0) {
      const updatedUser = await User.findByIdAndUpdate(req.user.userId, userUpdates, {
        new: true,
        runValidators: true,
      }).select('-password_hash');
      user = updatedUser ?? user;
    }

    const profileOps: Record<string, Record<string, unknown>> = {};
    if (Object.keys(profileUpdates).length > 0) profileOps.$set = profileUpdates;
    if (Object.keys(profileUnsets).length > 0) profileOps.$unset = profileUnsets;

    let profile = await Profile.findOne({ user_id: req.user.userId });
    if (Object.keys(profileOps).length > 0 || !profile) {
      profile = await Profile.findOneAndUpdate(
        { user_id: req.user.userId },
        Object.keys(profileOps).length > 0
          ? profileOps
          : { $setOnInsert: { user_id: req.user.userId } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
    }

    res.json({
      success: true,
      data: {
        user,
        profile,
      },
    });
  } catch (error) {
    next(error);
  }
};
