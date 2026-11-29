import React from 'react';
import api, { initializeCsrf } from '../../lib/api';
import { ValidatedField } from '../../shared/components/ValidatedField';
import { useFormValidation } from '../../shared/hooks/useFormValidation';
import type { Category, Listing } from '../../shared/types';
import { positiveNumber, required, wholeNumber } from '../../shared/validation';

type EditableListing = Listing & {
    breed?: string | null;
    sex?: string | null;
    age_months?: number | null;
    description?: string | null;
    pickup_location?: string | null;
    health_information?: string | null;
    vaccination_information?: string | null;
};

type SellerListingEditorProps = {
    listing: EditableListing;
    categories: Category[];
    onSaved: () => void;
    onCancel: () => void;
    onError: (message: string) => void;
};

export function SellerListingEditor({ listing, categories, onSaved, onCancel, onError }: SellerListingEditorProps) {
    const headingRef = React.useRef<HTMLHeadingElement>(null);
    const [name, setName] = React.useState(listing.name);
    const [categoryId, setCategoryId] = React.useState(String(listing.category.id));
    const [pricingType, setPricingType] = React.useState<'PER_KILO' | 'PER_HEAD'>(listing.pricing_type);
    const [price, setPrice] = React.useState(listing.pricing_type === 'PER_KILO' ? listing.price_per_kilo ?? '' : listing.price_per_head ?? '');
    const [quantity, setQuantity] = React.useState(String(listing.quantity));
    const [breed, setBreed] = React.useState(listing.breed ?? '');
    const [sex, setSex] = React.useState(listing.sex ?? '');
    const [ageMonths, setAgeMonths] = React.useState(listing.age_months == null ? '' : String(listing.age_months));
    const [estimatedWeight, setEstimatedWeight] = React.useState(listing.estimated_weight_kg ?? '');
    const [description, setDescription] = React.useState(listing.description ?? '');
    const [pickupLocation, setPickupLocation] = React.useState(listing.pickup_location ?? '');
    const [healthInformation, setHealthInformation] = React.useState(listing.health_information ?? '');
    const [vaccinationInformation, setVaccinationInformation] = React.useState(listing.vaccination_information ?? '');
    const [saving, setSaving] = React.useState(false);
    const [submitAttempt, setSubmitAttempt] = React.useState(0);
    const formRef = React.useRef<HTMLFormElement>(null);
    const values = {
        name,
        categoryId,
        pricingType,
        price,
        quantity,
        breed,
        sex,
        ageMonths,
        estimatedWeight,
        description,
        pickupLocation,
        healthInformation,
        vaccinationInformation,
    };
    const validation = useFormValidation(values, {
        rules: {
            name: (value) => required(value, 'Listing name'),
            categoryId: (value) => required(value, 'Category'),
            pricingType: (value) => required(value, 'Pricing type'),
            price: (value) => positiveNumber(value, 'Price'),
            quantity: (value) => wholeNumber(value, 'Quantity', 1),
            ageMonths: (value) => value.trim() ? wholeNumber(value, 'Age in months', 0) : null,
            estimatedWeight: (value) => value.trim() ? positiveNumber(value, 'Estimated weight') : null,
        },
        fieldNameMap: {
            category_id: 'categoryId',
            pricing_type: 'pricingType',
            age_months: 'ageMonths',
            estimated_weight_kg: 'estimatedWeight',
            price_per_kilo: 'price',
            price_per_head: 'price',
            pickup_location: 'pickupLocation',
            health_information: 'healthInformation',
            vaccination_information: 'vaccinationInformation',
        },
        formRef,
    });

    React.useEffect(() => {
        headingRef.current?.focus();
    }, []);

    async function saveListing(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setSubmitAttempt((attempt) => attempt + 1);
        const quantityValue = Number(quantity);
        const ageValue = ageMonths === '' ? null : Number(ageMonths);
        if (!validation.validateForm().isValid) return;
        const submittedValues = { ...values };

        setSaving(true);
        try {
            await initializeCsrf();
            await api.put(`/api/seller/listings/${listing.id}`, {
                category_id: Number(categoryId),
                name: name.trim(),
                breed: breed.trim() || null,
                sex: sex.trim() || null,
                age_months: ageValue,
                estimated_weight_kg: estimatedWeight.trim() || null,
                quantity: quantityValue,
                description: description.trim() || null,
                pickup_location: pickupLocation.trim() || null,
                health_information: healthInformation.trim() || null,
                vaccination_information: vaccinationInformation.trim() || null,
                pricing_type: pricingType,
                price_per_kilo: pricingType === 'PER_KILO' ? price : null,
                price_per_head: pricingType === 'PER_HEAD' ? price : null,
            });
            validation.resetValidation();
            onSaved();
        } catch (requestError: any) {
            const fallbackMessage = requestError.userMessage
                ?? requestError.response?.data?.message
                ?? 'The listing could not be updated.';
            const appliedErrors = validation.applyBackendErrors(
                requestError.response?.data?.errors,
                submittedValues,
                fallbackMessage,
            );
            if (appliedErrors.formMessage) onError(appliedErrors.formMessage);
            else if (appliedErrors.mappedFields.length === 0) onError(fallbackMessage);
        } finally {
            setSaving(false);
        }
    }

    return <form ref={formRef} className="seller-listing-editor" noValidate onSubmit={saveListing} aria-labelledby={`edit-listing-title-${listing.id}`}>
        <h3 ref={headingRef} id={`edit-listing-title-${listing.id}`} tabIndex={-1}>Edit {listing.name}</h3>
        <div className="seller-listing-editor-fields">
            <ValidatedField name="name" serverError={validation.serverErrors.name} validationTrigger={submitAttempt} label="Listing name" value={name} onChange={(value) => { validation.markFieldChanged('name'); setName(value); }} validate={validation.validatorFor('name')} maxLength={180} />
            <ValidatedField name="categoryId" serverError={validation.serverErrors.categoryId} validationTrigger={submitAttempt} as="select" label="Category" value={categoryId} onChange={(value) => { validation.markFieldChanged('categoryId'); setCategoryId(value); }} validate={validation.validatorFor('categoryId')}>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</ValidatedField>
            <ValidatedField name="pricingType" serverError={validation.serverErrors.pricingType} validationTrigger={submitAttempt} as="select" label="Pricing type" value={pricingType} onChange={(value) => {
                validation.markFieldChanged('pricingType');
                validation.markFieldChanged('price');
                setPricingType(value as 'PER_KILO' | 'PER_HEAD');
                setPrice('');
            }}><option value="PER_HEAD">Per head</option><option value="PER_KILO">Per kilo</option></ValidatedField>
            <ValidatedField name="price" serverError={validation.serverErrors.price} validationTrigger={submitAttempt} label="Price" type="number" value={price} onChange={(value) => { validation.markFieldChanged('price'); setPrice(value); }} validate={validation.validatorFor('price')} />
            <ValidatedField name="quantity" serverError={validation.serverErrors.quantity} validationTrigger={submitAttempt} label="Available quantity" type="number" value={quantity} onChange={(value) => { validation.markFieldChanged('quantity'); setQuantity(value); }} validate={validation.validatorFor('quantity')} />
            <ValidatedField name="breed" serverError={validation.serverErrors.breed} validationTrigger={submitAttempt} label="Breed" value={breed} onChange={(value) => { validation.markFieldChanged('breed'); setBreed(value); }} maxLength={120} />
            <ValidatedField name="sex" serverError={validation.serverErrors.sex} validationTrigger={submitAttempt} label="Sex" value={sex} onChange={(value) => { validation.markFieldChanged('sex'); setSex(value); }} maxLength={20} />
            <ValidatedField name="ageMonths" serverError={validation.serverErrors.ageMonths} validationTrigger={submitAttempt} label="Age (months)" type="number" value={ageMonths} onChange={(value) => { validation.markFieldChanged('ageMonths'); setAgeMonths(value); }} validate={validation.validatorFor('ageMonths')} />
            <ValidatedField name="estimatedWeight" serverError={validation.serverErrors.estimatedWeight} validationTrigger={submitAttempt} label="Estimated weight (kg)" type="number" value={estimatedWeight} onChange={(value) => { validation.markFieldChanged('estimatedWeight'); setEstimatedWeight(value); }} validate={validation.validatorFor('estimatedWeight')} />
            <ValidatedField name="description" serverError={validation.serverErrors.description} validationTrigger={submitAttempt} as="textarea" label="Description" value={description} onChange={(value) => { validation.markFieldChanged('description'); setDescription(value); }} maxLength={5000} />
            <ValidatedField name="pickupLocation" serverError={validation.serverErrors.pickupLocation} validationTrigger={submitAttempt} label="Pickup location details" value={pickupLocation} onChange={(value) => { validation.markFieldChanged('pickupLocation'); setPickupLocation(value); }} maxLength={500} />
            <ValidatedField name="healthInformation" serverError={validation.serverErrors.healthInformation} validationTrigger={submitAttempt} as="textarea" label="Health information" value={healthInformation} onChange={(value) => { validation.markFieldChanged('healthInformation'); setHealthInformation(value); }} maxLength={3000} />
            <ValidatedField name="vaccinationInformation" serverError={validation.serverErrors.vaccinationInformation} validationTrigger={submitAttempt} as="textarea" label="Vaccination information" value={vaccinationInformation} onChange={(value) => { validation.markFieldChanged('vaccinationInformation'); setVaccinationInformation(value); }} maxLength={3000} />
        </div>
        <div className="seller-listing-editor-actions">
            <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save changes'}</button>
            <button type="button" className="seller-listing-cancel" disabled={saving} onClick={onCancel}>Cancel</button>
        </div>
    </form>;
}
