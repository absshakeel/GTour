import mongoose, { Schema, Document } from 'mongoose';
import crypto from 'crypto';

/** The two single-use links the API can email. */
export const AUTH_TOKEN_TYPES = ['email_verification', 'password_reset'] as const;
export type AuthTokenType = (typeof AUTH_TOKEN_TYPES)[number];

/**
 * A single-use token behind an emailed link.
 *
 * Only the SHA-256 hash is stored. The raw value exists exactly twice — in the
 * email body and in the URL the recipient clicks — so a database leak cannot be
 * replayed into an account takeover, which is the same reason a password is
 * stored hashed rather than plain.
 */
export interface IAuthToken extends Document {
  user_id: mongoose.Types.ObjectId;
  type: AuthTokenType;
  token_hash: string;
  expires_at: Date;
  used_at?: Date;
}

const AuthTokenSchema = new Schema<IAuthToken>(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: AUTH_TOKEN_TYPES,
      required: true,
    },
    token_hash: {
      type: String,
      required: true,
      unique: true,
    },
    expires_at: {
      type: Date,
      required: true,
    },
    used_at: {
      type: Date,
    },
  },
  { timestamps: true },
);

// Mongo removes expired tokens on its own, so nothing accumulates.
AuthTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });
AuthTokenSchema.index({ user_id: 1, type: 1 });

/** Hashes a raw token for storage and lookup. */
export function hashAuthToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** A fresh 256-bit token. `randomBytes` is CSPRNG-backed. */
export function generateAuthToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export default mongoose.model<IAuthToken>('AuthToken', AuthTokenSchema);
