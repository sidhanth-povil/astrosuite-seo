import type { Issue } from './audit.js';
import type { Page } from './html.js';

/** Required properties for Google rich results, checked on top-level JSON-LD entities (and those in `@graph`). */

type Entity = Record<string, unknown>;
/** A missing property: the message, and its path from the entity without list positions (`itemListElement.name`). */
interface Finding {
  message: string;
  path: string;
}
type Check = (entity: Entity, type: string) => Finding[];

const ARTICLES = new Set(['Article', 'BlogPosting', 'NewsArticle']);
const ONLINE_ONLY = new Set(['OnlineBusiness', 'OnlineStore']);
const LOCAL_SUFFIX = /(?:Business|Restaurant|Store)$/;
// ponytail: common LocalBusiness subtypes whose names don't end in Business/Restaurant/Store; extend as users report misses.
const LOCAL_TYPES = new Set([
  'AccountingService', 'AnimalShelter', 'Attorney', 'AutoDealer', 'AutoRepair', 'Bakery', 'BankOrCreditUnion', 'BarOrPub',
  'BeautySalon', 'BedAndBreakfast', 'Brewery', 'CafeOrCoffeeShop', 'Campground', 'ChildCare', 'DaySpa', 'Dentist', 'Distillery',
  'DryCleaningOrLaundry', 'Electrician', 'ExerciseGym', 'FoodEstablishment', 'GasStation', 'GeneralContractor', 'GolfCourse',
  'HairSalon', 'HealthClub', 'Hospital', 'Hostel', 'Hotel', 'IceCreamShop', 'InsuranceAgency', 'LegalService', 'Library', 'Locksmith',
  'MedicalClinic', 'Motel', 'MovieTheater', 'NailSalon', 'NightClub', 'Notary', 'Optician', 'PawnShop', 'Pharmacy', 'Physician',
  'Plumber', 'ProfessionalService', 'RealEstateAgent', 'Resort', 'RoofingContractor', 'SelfStorage', 'ShoppingCenter', 'SkiResort',
  'SportsActivityLocation', 'TattooParlor', 'TravelAgency', 'Winery',
]);

const isObject = (value: unknown): value is Entity => typeof value === 'object' && value !== null && !Array.isArray(value);
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : value == null ? [] : [value]);
const present = (value: unknown): boolean =>
  value != null && !(typeof value === 'string' && !value.trim()) && !(Array.isArray(value) && value.length === 0);

const finding = (message: string, path: string): Finding => ({ message, path });

/** `at` is the path of `entity` inside the checked one, e.g. `mainEntity.` for an FAQ question. */
const missing = (entity: Entity, label: string, props: string[], note = '', at = ''): Finding[] =>
  props.filter((prop) => !present(entity[prop])).map((prop) => finding(`${label} is missing ${prop}${note}`, `${at}${prop}`));

const required = (...props: string[]): Check => (entity, type) => missing(entity, type, props);

const article: Check = (entity, type) => [...missing(entity, type, ['headline']), ...missing(entity, type, ['image', 'datePublished'], ' (recommended)')];

const breadcrumbList: Check = (entity, type) => {
  const items = asList(entity.itemListElement);
  if (!items.length) return [finding(`${type} is missing itemListElement`, 'itemListElement')];
  return items.flatMap((raw, i) => {
    const item = isObject(raw) ? raw : {};
    const nested = isObject(item.item) ? item.item : {};
    const label = `${type} item ${i + 1}`;
    const hasUrl = typeof item.item === 'string' ? present(item.item) : present(nested['@id']) || present(nested.url);
    return [
      ...(present(item.position) ? [] : [finding(`${label} is missing position`, 'itemListElement.position')]),
      ...(present(item.name) || present(nested.name) ? [] : [finding(`${label} is missing name`, 'itemListElement.name')]),
      ...(hasUrl || i === items.length - 1 ? [] : [finding(`${label} is missing item (URL)`, 'itemListElement.item')]),
    ];
  });
};

const faqPage: Check = (entity, type) => {
  const questions = asList(entity.mainEntity);
  if (!questions.length) return [finding(`${type} is missing mainEntity`, 'mainEntity')];
  return questions.flatMap((raw, i) => {
    const question = isObject(raw) ? raw : {};
    const label = `${type} question ${i + 1}`;
    const answered = asList(question.acceptedAnswer).some((a) => isObject(a) && present(a.text));
    const noAnswer = answered ? [] : [finding(`${label} is missing acceptedAnswer.text`, 'mainEntity.acceptedAnswer.text')];
    return [...missing(question, label, ['name'], '', 'mainEntity.'), ...noAnswer];
  });
};

const product: Check = (entity, type) => [
  ...missing(entity, type, ['name']),
  ...(['offers', 'review', 'aggregateRating'].some((p) => present(entity[p])) ? [] : [finding(`${type} is missing offers, review or aggregateRating`, 'offers')]),
];

// A Map, not an object literal, so an @type like "constructor" or "__proto__" can't hit Object.prototype.
const CHECKS = new Map<string, Check>([
  ['Organization', required('name', 'url')],
  ['BreadcrumbList', breadcrumbList],
  ['FAQPage', faqPage],
  ['Product', product],
  ['Event', required('name', 'startDate', 'location')],
]);

const isLocalBusiness = (type: string) => !ONLINE_ONLY.has(type) && (LOCAL_SUFFIX.test(type) || LOCAL_TYPES.has(type));

function checkFor(type: string): Check | undefined {
  if (ARTICLES.has(type)) return article;
  if (isLocalBusiness(type)) return required('name', 'address');
  return CHECKS.get(type);
}

/** `@type` names without a schema.org prefix, e.g. `https://schema.org/Event` or `schema:Event` becomes `Event`. */
const typesOf = (entity: Entity) =>
  asList(entity['@type']).flatMap((t) => (typeof t === 'string' ? [t.trim().replace(/^.*[/#:]/, '')] : []));

/** Top-level entities: the value itself, the items of an array, and anything in `@graph`. */
function entities(value: unknown): Entity[] {
  if (Array.isArray(value)) return value.flatMap(entities);
  if (!isObject(value)) return [];
  return [value, ...entities(value['@graph'])];
}

function checkBlock(json: string, index: number, page: string): Issue[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    // No detail: the baseline keys invalid blocks by their order among the page's invalid blocks
    // (the second becomes `#2`), so editing a known broken block or adding valid ones keeps it known.
    return [{ level: 'error', rule: 'structured-data-invalid', page, message: `JSON-LD block ${index + 1} is not valid JSON: ${reason}` }];
  }
  return entities(data).flatMap((entity) =>
    typesOf(entity).flatMap((type) =>
      (checkFor(type)?.(entity, type) ?? []).map(
        ({ message, path }): Issue => ({ level: 'warning', rule: 'structured-data-missing', page, message, detail: `${type}.${path}` }),
      ),
    ),
  );
}

/** Invalid JSON-LD blocks (errors) and entities missing properties Google needs for rich results (warnings). */
export function checkStructuredData(page: Page): Issue[] {
  return page.jsonLd.flatMap((json, i) => checkBlock(json, i, page.path));
}
