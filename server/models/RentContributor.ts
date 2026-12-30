/**
 * @file Кто участвует в целях студии. Это не роль, не долг и не право бронировать.
 * Остальные пользователи студией пользуются и в список не входят.
 */
import mongoose, { type HydratedDocument, type Model } from 'mongoose';

/** Участник целей. Месячная доля ему не назначается. */
export interface RentContributorDoc {
    userId: string;
    active: boolean;
    addedBy: string;
    displayName: string;
    removedAt?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}

/** Hydrated-документ участника аренды. */
export type RentContributorDocument = HydratedDocument<RentContributorDoc>;

const rentContributorSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
            unique: true,
        },
        active: {
            type: Boolean,
            default: true,
        },
        addedBy: {
            type: String,
            required: true,
        },
        /** Имя на момент добавления: остаётся, если пользователя удалили. */
        displayName: {
            type: String,
            required: true,
            maxlength: 200,
        },
        removedAt: {
            type: Date,
            default: null,
        },
    },
    { timestamps: true },
);

const RentContributor =
    (mongoose.models.RentContributor as Model<RentContributorDoc> | undefined)
    ?? mongoose.model<RentContributorDoc>('RentContributor', rentContributorSchema);

export default RentContributor;
