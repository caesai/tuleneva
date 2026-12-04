/**
 * @file История цели аренды студии целиком.
 * Это не доля каждого: сумма, которую взносы должны закрыть.
 * Значения по умолчанию нет. Прошлый месяц эту историю не переписывает.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Цель, действующая с указанного месяца включительно. */
export interface RentTargetDoc {
    effectiveMonth: string;
    amountRubles: number;
    setBy: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ цели. */
export type RentTargetDocument = HydratedDocument<RentTargetDoc>;

const rentTargetSchema = new mongoose.Schema(
    {
        effectiveMonth: {
            type: String,
            required: true,
            unique: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
        amountRubles: {
            type: Number,
            required: true,
            min: 1,
        },
        setBy: {
            type: String,
            required: true,
        },
    },
    { timestamps: true },
);

const RentTarget =
    (mongoose.models.RentTarget as Model<RentTargetDoc> | undefined)
    ?? mongoose.model<RentTargetDoc>('RentTarget', rentTargetSchema);

export default RentTarget;
