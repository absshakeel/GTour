import mongoose, { Schema, Document } from 'mongoose';

export interface IVehicle extends Document {
  name: string;
  type: string;
  capacity: number;
  price_per_day: number;
  features: string[];
  images: string[];
  /** How many identical units the provider has. Defaults to 1. */
  default_units?: number;
  provider_id: mongoose.Types.ObjectId;
  /** Destination the vehicle is based in and priced for. */
  destination_id: mongoose.Types.ObjectId;
}

const VehicleSchema = new Schema<IVehicle>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      required: true,
      trim: true,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
    },
    price_per_day: {
      type: Number,
      required: true,
      min: 0,
    },
    features: [
      {
        type: String,
      },
    ],
    images: [
      {
        type: String,
      },
    ],
    default_units: {
      type: Number,
      min: 1,
      // A single vehicle is the common case, and the availability engine caps
      // published units at this figure.
      default: 1,
    },
    provider_id: {
      type: Schema.Types.ObjectId,
      ref: 'VehicleProvider',
      required: true,
    },
    // Fleet is published per destination so `/destinations/:id` can list
    // vehicles without scanning the whole collection.
    destination_id: {
      type: Schema.Types.ObjectId,
      ref: 'Destination',
      required: true,
    },
  },
  {
    timestamps: true,
  },
);

VehicleSchema.index({ provider_id: 1 });
VehicleSchema.index({ destination_id: 1 });
VehicleSchema.index({ price_per_day: 1 });

export default mongoose.model<IVehicle>('Vehicle', VehicleSchema);
