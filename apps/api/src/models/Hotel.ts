import mongoose, { Schema, Document } from 'mongoose';
import { PaymentPolicy } from '@gtour/shared-types';

export interface IHotel extends Document {
  name: string;
  description: string;
  address: string;
  phone?: string;
  email?: string;
  images: string[];
  rating?: number;
  payment_policy: PaymentPolicy;
  destination_id: mongoose.Types.ObjectId;
  owner_id: mongoose.Types.ObjectId;
}

const HotelSchema = new Schema<IHotel>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      required: true,
    },
    address: {
      type: String,
      required: true,
    },
    phone: {
      type: String,
      trim: true,
    },
    email: {
      type: String,
      trim: true,
    },
    images: [
      {
        type: String,
      },
    ],
    rating: {
      type: Number,
      min: 0,
      max: 5,
    },
    // When this property expects to be paid. Stored per hotel so the booking
    // flow can read the policy the guest agreed to at request time.
    payment_policy: {
      type: String,
      enum: Object.values(PaymentPolicy),
      default: PaymentPolicy.PAY_ON_CONFIRMATION,
    },
    destination_id: {
      type: Schema.Types.ObjectId,
      ref: 'Destination',
      required: true,
    },
    // Every property belongs to exactly one hotel owner account. Provider
    // authorization and dashboard scoping are derived from this reference.
    owner_id: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

HotelSchema.index({ destination_id: 1 });
HotelSchema.index({ owner_id: 1 });
HotelSchema.index({ rating: -1 });
HotelSchema.index({ name: 'text', description: 'text' });

export default mongoose.model<IHotel>('Hotel', HotelSchema);
