/**
 * @file Месяц, который админ удалил и который не нужно открывать снова.
 * Чтение журнала само создаёт текущий месяц активному участнику.
 * Без этой записи удаление текущего месяца не удержится до следующего чтения.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Пара «человек + месяц», которую журнал больше не начисляет сам. */
export interface RentSkippedMonthDoc {
    userId: string;
    month: string;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ пропущенного месяца. */
export type RentSkippedMonthDocument = HydratedDocument<RentSkippedMonthDoc>;

const rentSkippedMonthSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
        },
        month: {
            type: String,
            required: true,
            match: /^\d{4}-(0[1-9]|1[0-2])$/,
        },
    },
    { timestamps: true },
);

rentSkippedMonthSchema.index({ userId: 1, month: 1 }, { unique: true });

const RentSkippedMonth =
    (mongoose.models.RentSkippedMonth as Model<RentSkippedMonthDoc> | undefined)
    ?? mongoose.model<RentSkippedMonthDoc>('RentSkippedMonth', rentSkippedMonthSchema);

export default RentSkippedMonth;
