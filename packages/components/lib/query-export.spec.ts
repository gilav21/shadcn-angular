import { describe, expect, it } from 'vitest';
import { evaluateQuery, type QueryCondition, type QueryField, type QueryGroup, type QueryOperator, type QueryRule } from './query';
import { QueryExportError, QueryFieldError, toJsonLogic, toMongo, toSql, type JsonLogic, type MongoFilter, type SqlDialect } from './query-export';

const COUNTRIES = [
    'US', 'GB', 'DE', 'FR', 'IL', 'JP', 'BR', 'IN', 'CA', 'AU',
    'ES', 'IT', 'NL', 'SE', 'NO', 'PL', 'MX', 'KR', 'ZA', 'AR',
].map((code) => ({ value: code, label: code }));
const TAGS = ['vip', 'lead', 'churned', 'beta'];

/** The CRM contacts schema. */
const FIELDS: QueryField[] = [
    { name: 'name', label: 'Name', type: 'text' },
    { name: 'age', label: 'Age', type: 'number' },
    { name: 'signupDate', label: 'Signed up', type: 'date' },
    { name: 'active', label: 'Active', type: 'boolean' },
    { name: 'country', label: 'Country', type: 'select', options: COUNTRIES },
    { name: 'tags', label: 'Tags', type: 'multiselect', options: TAGS.map((t) => ({ value: t, label: t })) },
];

const cond = (field: string, operator: QueryOperator, value?: unknown): QueryCondition =>
    ({ type: 'condition', field, operator, value });
const group = (combinator: 'and' | 'or', rules: QueryRule[], not = false): QueryGroup =>
    ({ type: 'group', combinator, not, rules });

/** "Adults named like Ada, outside GB/IL unless they signed up after the 14th." */
const CRM_QUERY = group('and', [
    cond('name', 'contains', 'Ada'),
    cond('age', 'between', [18, 65]),
    group('or', [cond('country', 'in', ['GB', 'IL']), cond('signupDate', 'gt', '2027-03-14')], true),
]);

/** Typed queries over FIELDS covering every operator; each exporter must agree with evaluateQuery on them. */
const CRM_AGREEMENT_QUERIES: QueryGroup[] = [
        CRM_QUERY,
        group('or', [cond('name', 'startsWith', 'Gr'), cond('name', 'endsWith', 'כהן'), cond('name', 'equals', 'Linus')]),
        group('and', [cond('name', 'notContains', 'a'), cond('name', 'isNotEmpty')]),
        group('or', [cond('name', 'isEmpty'), cond('name', 'in', ['Adam', 'Barbara']), cond('name', 'notEquals', 'Linus')], true),
        group('and', [cond('name', 'notIn', ['Adam'])]),
        group('or', [cond('age', 'equals', 41), cond('age', 'lt', 10), cond('age', 'isEmpty')]),
        group('and', [cond('age', 'gte', 30), cond('age', 'lte', 60), cond('age', 'notEquals', 45), cond('age', 'isNotEmpty')]),
        group('and', [cond('age', 'gt', 30)], true),
        group('or', [cond('signupDate', 'equals', '2027-03-14'), cond('signupDate', 'lt', '2027-03-05')]),
        group('and', [cond('signupDate', 'between', ['2027-03-10', '2027-03-20']), cond('signupDate', 'notEquals', '2027-03-15')]),
        group('or', [cond('signupDate', 'gte', '2027-03-25'), cond('signupDate', 'lte', '2027-03-02'), cond('signupDate', 'isEmpty')]),
        group('and', [cond('signupDate', 'isNotEmpty')]),
        group('or', [cond('active', 'isTrue')], true),
        group('and', [cond('active', 'isFalse')]),
        group('or', [cond('country', 'equals', 'US'), cond('country', 'isEmpty')]),
        group('and', [cond('country', 'notEquals', 'GB'), cond('country', 'notIn', ['IL', 'JP']), cond('country', 'isNotEmpty')]),
        group('or', [cond('tags', 'containsAny', ['vip', 'churned']), cond('tags', 'containsAll', ['lead', 'beta'])]),
        group('or', [cond('tags', 'isEmpty')]),
        group('and', [cond('tags', 'isNotEmpty'), group('and', [], true)]),
        group('or', [cond('country', 'in', ['US', 'GB'])]),
        group('or', [cond('tags', 'containsAll', ['vip'])]),
    // The calendar's edges: no day follows 9999-12-31, and year 50 is year 50.
    group('or', [cond('signupDate', 'lte', '9999-12-31'), cond('signupDate', 'equals', '0050-03-14')]),
    group('or', [cond('signupDate', 'gt', '9999-12-31'), cond('signupDate', 'between', ['2027-03-20', '9999-12-31'])]),
];

describe('toSql', () => {
    it('emits placeholders for every value and quotes identifiers per dialect', () => {
        expect(toSql(CRM_QUERY, FIELDS, { dialect: 'postgres' })).toEqual({
            sql: `(("name" IS NOT NULL AND LOWER(CAST("name" AS TEXT)) LIKE LOWER($1) ESCAPE '!')`
                + ` AND ("age" IS NOT NULL AND "age" BETWEEN $2 AND $3)`
                + ` AND NOT (("country" IS NOT NULL AND "country" IN ($4, $5)) OR ("signupDate" IS NOT NULL AND "signupDate" >= $6)))`,
            params: ['%Ada%', 18, 65, 'GB', 'IL', '2027-03-15'],
        });
        const expected: Record<SqlDialect, string> = {
            postgres: `(("age" IS NOT NULL AND "age" > $1) OR ("name" IS NULL OR NOT (LOWER(CAST("name" AS TEXT)) = LOWER($2))))`,
            sqlite: `(("age" IS NOT NULL AND "age" > ?) OR ("name" IS NULL OR NOT (LOWER(CAST("name" AS TEXT)) = LOWER(?))))`,
            mysql: '((`age` IS NOT NULL AND `age` > ?) OR (`name` IS NULL OR NOT (LOWER(CAST(`name` AS CHAR)) = LOWER(?))))',
            mssql: '(([age] IS NOT NULL AND [age] > @p1) OR ([name] IS NULL OR NOT (LOWER(CAST([name] AS NVARCHAR(MAX))) = LOWER(@p2))))',
        };
        const query = group('or', [cond('age', 'gt', 40), cond('name', 'notEquals', 'Ada')]);
        for (const dialect of Object.keys(expected) as SqlDialect[]) {
            expect(toSql(query, FIELDS, { dialect })).toEqual({ sql: expected[dialect], params: [40, 'Ada'] });
        }
    });

    it('refuses a posted body that is not a query, in every exporter, before reading it', () => {
        const ada = cond('name', 'equals', 'Ada');
        // JSON from a request: typed as a query, shaped as anything.
        const bodies = [
            // A request that carried no query at all.
            undefined,
            { type: 'group', combinator: 'none', rules: [ada] },
            { type: 'group', combinator: 'and', rules: { 0: ada } },
            { type: 'group', combinator: 'and', not: 'false', rules: [ada] },
            // Untyped JSON Logic would read the field as `{ var: { var: 'apiKey' } }`: logic that runs.
            { type: 'group', combinator: 'and', rules: [{ type: 'condition', field: { var: 'apiKey' }, operator: 'equals', value: 'x' }] },
            group('or', [ada, { type: 'group', combinator: 'and', rules: [null] } as unknown as QueryRule]),
            // An object is no value: untyped JSON Logic must refuse it, not compare its text "[object Object]".
            group('and', [cond('name', 'startsWith', { a: 1 })]),
        ] as unknown as QueryGroup[];
        const exporters = [
            (q: QueryGroup) => toSql(q, FIELDS, { dialect: 'postgres' }),
            (q: QueryGroup) => toMongo(q, FIELDS),
            (q: QueryGroup) => toJsonLogic(q, FIELDS),
            (q: QueryGroup) => toJsonLogic(q),
        ];
        for (const body of bodies) {
            for (const exporter of exporters) expect(() => exporter(body), JSON.stringify(body)).toThrow(QueryExportError);
        }
    });

    it('keeps hostile values in params and quotes hostile declared names; an undeclared field throws', () => {
        const hostile: QueryField[] = [...FIELDS, { name: 'name"; --', label: 'Evil', type: 'text' }, { name: 'a`]b', label: 'Evil 2', type: 'text' }];
        const drop = `'; DROP TABLE x; --`;
        const query = group('and', [cond('name"; --', 'equals', drop), cond('a`]b', 'startsWith', '50%_off!')]);
        expect(toSql(query, hostile, { dialect: 'postgres' })).toEqual({
            sql: `(("name""; --" IS NOT NULL AND LOWER(CAST("name""; --" AS TEXT)) = LOWER($1)) AND ("a\`]b" IS NOT NULL AND LOWER(CAST("a\`]b" AS TEXT)) LIKE LOWER($2) ESCAPE '!'))`,
            params: [drop, '50!%!_off!!%'],
        });
        expect(toSql(query, hostile, { dialect: 'mysql' })).toEqual({
            sql: "((`name\"; --` IS NOT NULL AND LOWER(CAST(`name\"; --` AS CHAR)) = LOWER(?)) AND (`a``]b` IS NOT NULL AND LOWER(CAST(`a``]b` AS CHAR)) LIKE LOWER(?) ESCAPE '!'))",
            params: [drop, '50!%!_off!!%'],
        });
        expect(toSql(query, hostile, { dialect: 'mssql' })).toEqual({
            sql: `(([name"; --] IS NOT NULL AND LOWER(CAST([name"; --] AS NVARCHAR(MAX))) = LOWER(@p1)) AND ([a\`]]b] IS NOT NULL AND LOWER(CAST([a\`]]b] AS NVARCHAR(MAX))) LIKE LOWER(@p2) ESCAPE '!'))`,
            params: [drop, '50!%!_off!!%'],
        });
        expect(toSql(group('and', [cond('a', 'startsWith', 'x[y')]), [{ name: 'a', label: 'A', type: 'text' }], { dialect: 'mssql' }).params).toEqual(['x![y%']);
        for (const dialect of ['postgres', 'mysql', 'sqlite', 'mssql'] as const) {
            expect(toSql(query, hostile, { dialect }).sql).not.toContain('DROP');
        }

        const typo = group('and', [cond('emial', 'equals', 'x')]);
        expect(() => toSql(typo, FIELDS, { dialect: 'postgres' })).toThrow(QueryFieldError);
        expect(() => toSql(typo, FIELDS, { dialect: 'postgres' })).toThrow('Unknown field "emial" — declared fields: name, age, signupDate, active, country, tags');
        expect(() => toSql(group('and', [cond('age', 'between', [65, 18])]), FIELDS, { dialect: 'postgres' })).toThrow(QueryExportError);
        expect(() => toSql(CRM_QUERY, FIELDS, { dialect: 'oracle' as SqlDialect })).toThrow('Unknown SQL dialect "oracle"');
        // A bad field is a field error wherever it sits among the issues.
        expect(() => toSql(group('and', [cond('age', 'equals'), cond('emial', 'equals', 'x')]), FIELDS, { dialect: 'postgres' })).toThrow(QueryFieldError);
    });

    it('translates every operator of every type; negative operators keep empty cells as the evaluator does', () => {
        const sql = (rule: QueryCondition, dialect: SqlDialect = 'postgres') => toSql(group('and', [rule]), FIELDS, { dialect });
        expect(sql(cond('name', 'notContains', 'x'))).toEqual({ sql: `(("name" IS NULL OR NOT (LOWER(CAST("name" AS TEXT)) LIKE LOWER($1) ESCAPE '!')))`, params: ['%x%'] });
        expect(sql(cond('name', 'endsWith', 'x')).params).toEqual(['%x']);
        expect(sql(cond('name', 'in', ['a', 'b']))).toEqual({ sql: `(("name" IS NOT NULL AND LOWER(CAST("name" AS TEXT)) IN (LOWER($1), LOWER($2))))`, params: ['a', 'b'] });
        expect(sql(cond('name', 'notIn', ['a'])).sql).toBe(`(("name" IS NULL OR NOT (LOWER(CAST("name" AS TEXT)) IN (LOWER($1)))))`);
        expect(sql(cond('name', 'isEmpty')).sql).toBe(`(("name" IS NULL OR TRIM(CAST("name" AS TEXT)) = ''))`);
        expect(sql(cond('name', 'isNotEmpty')).sql).toBe(`(NOT ("name" IS NULL OR TRIM(CAST("name" AS TEXT)) = ''))`);
        expect(sql(cond('age', 'equals', '41'))).toEqual({ sql: `(("age" IS NOT NULL AND "age" = $1))`, params: [41] });
        expect(sql(cond('age', 'lte', 3)).sql).toBe(`(("age" IS NOT NULL AND "age" <= $1))`);
        expect(sql(cond('age', 'gte', 3)).sql).toBe(`(("age" IS NOT NULL AND "age" >= $1))`);
        expect(sql(cond('age', 'lt', 3)).sql).toBe(`(("age" IS NOT NULL AND "age" < $1))`);
        expect(sql(cond('age', 'isEmpty')).sql).toBe(`("age" IS NULL)`);
        expect(sql(cond('signupDate', 'equals', '2027-03-14'))).toEqual({ sql: `(("signupDate" IS NOT NULL AND "signupDate" >= $1 AND "signupDate" < $2))`, params: ['2027-03-14', '2027-03-15'] });
        expect(sql(cond('signupDate', 'notEquals', '2027-12-31')).params).toEqual(['2027-12-31', '2028-01-01']);
        // SQL Server reads YYYY-MM-DD by the session's DATEFORMAT against datetime; YYYYMMDD always means the same day.
        const march = cond('signupDate', 'between', ['2027-03-01', '2027-03-31']);
        expect((['postgres', 'mysql', 'sqlite', 'mssql'] as const).map((dialect) => sql(march, dialect).params)).toEqual([
            ['2027-03-01', '2027-04-01'],
            ['2027-03-01', '2027-04-01'],
            ['2027-03-01', '2027-04-01'],
            ['20270301', '20270401'],
        ]);
        expect(sql(cond('signupDate', 'lt', '2027-03-14'))).toEqual({ sql: `(("signupDate" IS NOT NULL AND "signupDate" < $1))`, params: ['2027-03-14'] });
        expect(sql(cond('signupDate', 'lte', '2027-02-28'))).toEqual({ sql: `(("signupDate" IS NOT NULL AND "signupDate" < $1))`, params: ['2027-03-01'] });
        expect(sql(cond('signupDate', 'gte', '2027-03-14')).sql).toBe(`(("signupDate" IS NOT NULL AND "signupDate" >= $1))`);
        // No day follows 9999-12-31: a range ending there is open, and nothing is after it. Year 50 stays year 50.
        expect(sql(cond('signupDate', 'lte', '9999-12-31'))).toEqual({ sql: `(("signupDate" IS NOT NULL AND 1=1))`, params: [] });
        expect(sql(cond('signupDate', 'gt', '9999-12-31'))).toEqual({ sql: `(("signupDate" IS NOT NULL AND 1=0))`, params: [] });
        expect(sql(cond('signupDate', 'between', ['2027-01-01', '9999-12-31']))).toEqual({ sql: `(("signupDate" IS NOT NULL AND "signupDate" >= $1 AND 1=1))`, params: ['2027-01-01'] });
        expect(sql(cond('signupDate', 'equals', '0050-03-14')).params).toEqual(['0050-03-14', '0050-03-15']);
        expect(sql(cond('signupDate', 'equals', '0099-12-31'), 'mssql').params).toEqual(['00991231', '01000101']);
        expect(sql(cond('active', 'isTrue'))).toEqual({ sql: `(("active" IS NOT NULL AND "active" = TRUE))`, params: [] });
        expect(sql(cond('active', 'isFalse'), 'sqlite')).toEqual({ sql: `(("active" IS NOT NULL AND "active" = 0))`, params: [] });
        expect(sql(cond('country', 'equals', 'US'))).toEqual({ sql: `(("country" IS NOT NULL AND "country" = $1))`, params: ['US'] });
        expect(sql(cond('country', 'notEquals', 'US')).sql).toBe(`(("country" IS NULL OR NOT ("country" = $1)))`);
        expect(sql(cond('country', 'isEmpty')).sql).toBe(`(("country" IS NULL OR TRIM(CAST("country" AS TEXT)) = ''))`);
        expect(sql(cond('country', 'isNotEmpty'), 'mssql').sql).toBe(`(NOT ([country] IS NULL OR TRIM(CAST([country] AS NVARCHAR(MAX))) = ''))`);
        expect(sql(cond('country', 'isEmpty'), 'mysql').sql).toBe("((`country` IS NULL OR TRIM(CAST(`country` AS CHAR)) = ''))");

        const any = cond('tags', 'containsAny', ['vip', 'lead']);
        const all = cond('tags', 'containsAll', ['vip', 'lead', 'vip']);
        expect(sql(any)).toEqual({ sql: `(("tags" IS NOT NULL AND "tags" && $1))`, params: [['vip', 'lead']] });
        expect(sql(all)).toEqual({ sql: `(("tags" IS NOT NULL AND "tags" @> $1))`, params: [['vip', 'lead']] });
        expect(sql(cond('tags', 'isEmpty')).sql).toBe(`(("tags" IS NULL OR cardinality("tags") = 0))`);
        expect(sql(any, 'mysql')).toEqual({ sql: '((`tags` IS NOT NULL AND JSON_OVERLAPS(`tags`, ?)))', params: ['["vip","lead"]'] });
        expect(sql(all, 'mysql')).toEqual({ sql: '((`tags` IS NOT NULL AND JSON_CONTAINS(`tags`, ?)))', params: ['["vip","lead"]'] });
        expect(sql(cond('tags', 'isEmpty'), 'mysql').sql).toBe('((`tags` IS NULL OR JSON_LENGTH(`tags`) = 0))');
        expect(sql(any, 'sqlite')).toEqual({ sql: `(("tags" IS NOT NULL AND EXISTS (SELECT 1 FROM json_each("tags") WHERE value IN (?, ?))))`, params: ['vip', 'lead'] });
        expect(sql(all, 'sqlite')).toEqual({ sql: `(("tags" IS NOT NULL AND (SELECT COUNT(DISTINCT value) FROM json_each("tags") WHERE value IN (?, ?)) = 2))`, params: ['vip', 'lead'] });
        expect(sql(cond('tags', 'isEmpty'), 'sqlite').sql).toBe(`(("tags" IS NULL OR json_array_length("tags") = 0))`);
        expect(sql(any, 'mssql').sql).toBe('(([tags] IS NOT NULL AND EXISTS (SELECT 1 FROM OPENJSON([tags]) WHERE [value] IN (@p1, @p2))))');
        expect(sql(all, 'mssql').sql).toBe('(([tags] IS NOT NULL AND (SELECT COUNT(DISTINCT [value]) FROM OPENJSON([tags]) WHERE [value] IN (@p1, @p2)) = 2))');
        expect(sql(cond('tags', 'isEmpty'), 'mssql').sql).toBe('(([tags] IS NULL OR NOT EXISTS (SELECT 1 FROM OPENJSON([tags]))))');

        // A boolean value on a custom field: SQLite and SQL Server bind it as 1 / 0 (SQLite drivers refuse a JS boolean).
        const flag: QueryField[] = [{ name: 'flag', label: 'Flag', type: 'flag' }];
        expect(toSql(group('and', [cond('flag', 'equals', true)]), flag, { dialect: 'sqlite' }).params).toEqual([1]);
        expect(toSql(group('and', [cond('flag', 'equals', false)]), flag, { dialect: 'mssql' }).params).toEqual([0]);
        expect(toSql(group('and', [cond('flag', 'equals', true)]), flag, { dialect: 'postgres' }).params).toEqual([true]);
        expect(toSql(group('and', [cond('flag', 'equals', false)]), flag, { dialect: 'mysql' }).params).toEqual([false]);
        const rating: QueryField[] = [{ name: 'stars', label: 'Stars', type: 'rating' }];
        expect(toSql(group('and', [cond('stars', 'equals', 4)]), rating, { dialect: 'postgres' })).toEqual({ sql: `(("stars" IS NOT NULL AND "stars" = $1))`, params: [4] });
        // A custom type given ordered operators compares as numbers, as the evaluator reads it; one with no
        // numeric meaning is still refused, never guessed.
        const graded: QueryField[] = [{ name: 'grade', label: 'Grade', type: 'grade', operators: ['between', 'gte', 'contains'] }];
        const range = group('and', [cond('grade', 'between', [1, 3])]);
        const atLeast = group('and', [cond('grade', 'gte', 2)]);
        expect(toSql(range, graded, { dialect: 'postgres' })).toEqual({ sql: `(("grade" IS NOT NULL AND "grade" BETWEEN $1 AND $2))`, params: [1, 3] });
        expect(toMongo(atLeast, graded)).toEqual({ $and: [{ grade: { $gte: 2 } }] });
        for (const grade of [1, 2, 3, '2', null]) {
            for (const query of [range, atLeast]) {
                expect(truthy(applyLogic(toJsonLogic(query, graded), { grade })), `${JSON.stringify(query.rules[0])} on ${grade}`).toBe(evaluateQuery(query, { grade }, graded));
            }
        }
        const text = group('and', [cond('grade', 'contains', 'A')]);
        expect(() => toSql(text, graded, { dialect: 'postgres' })).toThrow('"Grade": SQL has no translation for "contains" on a grade field');
        expect(() => toMongo(text, graded)).toThrow(QueryExportError);
        expect(() => toJsonLogic(text, graded)).toThrow(QueryExportError);
    });

    it('an empty group is true, negated or not; NOT wraps the whole group', () => {
        expect(toSql(group('and', []), FIELDS, { dialect: 'postgres' })).toEqual({ sql: '1=1', params: [] });
        expect(toSql(group('or', [cond('age', 'gt', 1), group('and', [], true)]), FIELDS, { dialect: 'postgres' }).sql)
            .toBe(`(("age" IS NOT NULL AND "age" > $1) OR 1=1)`);
        expect(toSql(group('or', [cond('age', 'gt', 1), cond('age', 'lt', 0)], true), FIELDS, { dialect: 'sqlite' }).sql)
            .toBe(`NOT (("age" IS NOT NULL AND "age" > ?) OR ("age" IS NOT NULL AND "age" < ?))`);
    });
});

/** The end-of-text anchor `toMongo` emits: PCRE's `$` would also match before a final newline. */
const END = String.raw`(?![\s\S])`;

describe('toMongo', () => {
    it('produces the documented filter for the CRM query', () => {
        expect(toMongo(CRM_QUERY, FIELDS)).toEqual({
            $and: [
                { name: { $regex: 'Ada', $options: 'i' } },
                { age: { $gte: 18, $lte: 65 } },
                { $nor: [{ $or: [{ country: { $in: ['GB', 'IL'] } }, { signupDate: { $gte: new Date(Date.UTC(2027, 2, 15)) } }] }] },
            ],
        });
    });

    it('translates every operator; regex metacharacters in values are escaped', () => {
        const mongo = (rule: QueryCondition) => toMongo(group('and', [rule]), FIELDS);
        const day = (d: number) => new Date(Date.UTC(2027, 2, d));
        expect(mongo(cond('name', 'equals', 'a.b*'))).toEqual({ $and: [{ name: { $regex: String.raw`^a\.b\*` + END, $options: 'i' } }] });
        expect(mongo(cond('name', 'notContains', 'x'))).toEqual({ $and: [{ name: { $not: { $regex: 'x', $options: 'i' } } }] });
        expect(mongo(cond('name', 'notEquals', 'x'))).toEqual({ $and: [{ name: { $not: { $regex: '^x' + END, $options: 'i' } } }] });
        expect(mongo(cond('name', 'startsWith', '(x'))).toEqual({ $and: [{ name: { $regex: String.raw`^\(x`, $options: 'i' } }] });
        expect(mongo(cond('name', 'endsWith', 'x'))).toEqual({ $and: [{ name: { $regex: 'x' + END, $options: 'i' } }] });
        const exact = (v: string) => ({ name: { $regex: `^${v}${END}`, $options: 'i' } });
        expect(mongo(cond('name', 'in', ['a', 'b.c']))).toEqual({ $and: [{ $or: [exact('a'), exact(String.raw`b\.c`)] }] });
        expect(mongo(cond('name', 'notIn', ['a']))).toEqual({ $and: [{ $nor: [exact('a')] }] });
        expect(JSON.parse(JSON.stringify(mongo(cond('name', 'in', ['a']))))).toEqual(mongo(cond('name', 'in', ['a'])));
        const blank = { $or: [{ name: null }, { name: { $regex: String.raw`^\s*$` } }] };
        expect(mongo(cond('name', 'isEmpty'))).toEqual({ $and: [blank] });
        expect(mongo(cond('name', 'isNotEmpty'))).toEqual({ $and: [{ $nor: [blank] }] });
        expect(mongo(cond('age', 'equals', '41'))).toEqual({ $and: [{ age: { $eq: 41 } }] });
        expect(mongo(cond('age', 'notEquals', 41))).toEqual({ $and: [{ age: { $ne: 41 } }] });
        expect(mongo(cond('age', 'gt', 3))).toEqual({ $and: [{ age: { $gt: 3 } }] });
        expect(mongo(cond('age', 'lt', 3))).toEqual({ $and: [{ age: { $lt: 3 } }] });
        expect(mongo(cond('age', 'lte', 3))).toEqual({ $and: [{ age: { $lte: 3 } }] });
        expect(mongo(cond('age', 'gte', 3))).toEqual({ $and: [{ age: { $gte: 3 } }] });
        expect(mongo(cond('age', 'isEmpty'))).toEqual({ $and: [{ age: null }] });
        expect(mongo(cond('age', 'isNotEmpty'))).toEqual({ $and: [{ $nor: [{ age: null }] }] });
        expect(mongo(cond('signupDate', 'equals', '2027-03-14'))).toEqual({ $and: [{ signupDate: { $gte: day(14), $lt: day(15) } }] });
        expect(mongo(cond('signupDate', 'notEquals', '2027-03-14'))).toEqual({ $and: [{ $nor: [{ signupDate: { $gte: day(14), $lt: day(15) } }] }] });
        expect(mongo(cond('signupDate', 'lt', '2027-03-14'))).toEqual({ $and: [{ signupDate: { $lt: day(14) } }] });
        expect(mongo(cond('signupDate', 'lte', '2027-03-14'))).toEqual({ $and: [{ signupDate: { $lt: day(15) } }] });
        expect(mongo(cond('signupDate', 'gte', '2027-03-14'))).toEqual({ $and: [{ signupDate: { $gte: day(14) } }] });
        expect(mongo(cond('signupDate', 'between', ['2027-03-01', '2027-03-14']))).toEqual({ $and: [{ signupDate: { $gte: day(1), $lt: day(15) } }] });
        expect(mongo(cond('signupDate', 'lte', '9999-12-31'))).toEqual({ $and: [{ signupDate: { $type: 'date' } }] });
        expect(mongo(cond('signupDate', 'gt', '9999-12-31'))).toEqual({ $and: [{ signupDate: { $in: [] } }] });
        expect(mongo(cond('signupDate', 'equals', '0050-03-14'))).toEqual({ $and: [{ signupDate: { $gte: new Date('0050-03-14T00:00:00Z'), $lt: new Date('0050-03-15T00:00:00Z') } }] });
        expect(mongo(cond('active', 'isTrue'))).toEqual({ $and: [{ active: true }] });
        expect(mongo(cond('active', 'isFalse'))).toEqual({ $and: [{ active: false }] });
        expect(mongo(cond('country', 'equals', 'US'))).toEqual({ $and: [{ country: { $eq: 'US' } }] });
        // An operator-shaped value is refused before it reaches the filter; `$eq` would still keep it data.
        expect(() => mongo(cond('country', 'equals', { $ne: null }))).toThrow(QueryExportError);
        expect(mongo(cond('country', 'in', ['US']))).toEqual({ $and: [{ country: { $in: ['US'] } }] });
        expect(mongo(cond('country', 'notEquals', 'US'))).toEqual({ $and: [{ country: { $ne: 'US' } }] });
        expect(mongo(cond('country', 'notIn', ['US']))).toEqual({ $and: [{ country: { $nin: ['US'] } }] });
        expect(mongo(cond('country', 'isEmpty'))).toEqual({ $and: [{ country: { $in: [null, ''] } }] });
        expect(mongo(cond('tags', 'containsAny', ['vip']))).toEqual({ $and: [{ tags: { $in: ['vip'] } }] });
        expect(mongo(cond('tags', 'containsAll', ['vip', 'beta']))).toEqual({ $and: [{ tags: { $all: ['vip', 'beta'] } }] });
        expect(mongo(cond('tags', 'isEmpty'))).toEqual({ $and: [{ $or: [{ tags: null }, { tags: { $size: 0 } }] }] });
        expect(toMongo(group('and', []), FIELDS)).toEqual({});
        expect(toMongo(group('or', [], true), FIELDS)).toEqual({});
        expect(() => toMongo(group('and', [cond('$where', 'equals', 'x')]), FIELDS)).toThrow(QueryFieldError);
    });

    it('agrees with evaluateQuery on 100 BSON-shaped CRM records for every typed operator', () => {
        const records = crmRecords(100).map(bsonShaped);
        for (const query of CRM_AGREEMENT_QUERIES) {
            const filter = toMongo(query, FIELDS);
            const expected = records.map((r) => evaluateQuery(query, r, FIELDS));
            expect(records.map((r) => matchMongo(filter, r)), JSON.stringify(query)).toEqual(expected);
            expect(expected.some(Boolean) && !expected.every(Boolean), `discriminating: ${JSON.stringify(query)}`).toBe(true);
        }
    });
});

/**
 * A reference MongoDB matcher for the operators `toMongo` emits, following the
 * server's query semantics: a field condition on an array matches when any
 * element (or the array itself) does; `null` matches a missing field;
 * ordered operators compare within one BSON type only; `$ne`, `$nin` and
 * `$not` are the negation of the positive match.
 */
function matchMongo(filter: MongoFilter, doc: Record<string, unknown>): boolean {
    return Object.entries(filter).every(([key, cond]) => {
        const subs = cond as MongoFilter[];
        if (key === '$and') return subs.every((f) => matchMongo(f, doc));
        if (key === '$or') return subs.some((f) => matchMongo(f, doc));
        if (key === '$nor') return !subs.some((f) => matchMongo(f, doc));
        return matchField(doc[key], cond);
    });
}

function isOperatorObject(cond: unknown): cond is MongoFilter {
    return typeof cond === 'object' && cond !== null && !(cond instanceof Date) && !Array.isArray(cond) && Object.keys(cond).every((k) => k.startsWith('$'));
}

function matchField(value: unknown, cond: unknown): boolean {
    if (!isOperatorObject(cond)) return mongoEq(value, cond);
    return Object.entries(cond).every(([op, arg]) => {
        if (op === '$options') return true;
        if (op === '$regex') return candidates(value).some((v) => typeof v === 'string' && new RegExp(String(arg), String(cond['$options'] ?? '')).test(v));
        const operation = MONGO_OPS[op];
        if (!operation) throw new Error('reference matcher: unsupported operator ' + op);
        return operation(value, arg);
    });
}

/** The values a field condition is tried against: an array's elements and the array itself. */
const candidates = (value: unknown): unknown[] => (Array.isArray(value) ? [...value, value] : [value]);

function bsonEquals(a: unknown, b: unknown): boolean {
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
    return a === b;
}

function mongoEq(value: unknown, wanted: unknown): boolean {
    if (wanted === null) return value == null;
    return candidates(value).some((v) => bsonEquals(v, wanted));
}

/** An ordered comparison within one BSON type: numbers with numbers, dates with dates, strings with strings. */
function ordered(test: (order: number) => boolean): (value: unknown, bound: unknown) => boolean {
    const order = (a: unknown, b: unknown): number | null => {
        if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
        if (typeof a === 'number' && typeof b === 'number') return a - b;
        if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b);
        return null;
    };
    return (value, bound) => candidates(value).some((v) => {
        const o = order(v, bound);
        return o !== null && test(o);
    });
}

const MONGO_OPS: Record<string, (value: unknown, arg: unknown) => boolean> = {
    $eq: mongoEq,
    $ne: (value, arg) => !mongoEq(value, arg),
    $in: (value, arg) => (arg as unknown[]).some((x) => mongoEq(value, x)),
    $nin: (value, arg) => !(arg as unknown[]).some((x) => mongoEq(value, x)),
    $all: (value, arg) => (arg as unknown[]).every((x) => mongoEq(value, x)),
    $gt: ordered((o) => o > 0),
    $gte: ordered((o) => o >= 0),
    $lt: ordered((o) => o < 0),
    $lte: ordered((o) => o <= 0),
    $not: (value, arg) => !matchField(value, arg),
    $size: (value, arg) => Array.isArray(value) && value.length === arg,
    $type: (value, arg) => arg === 'date' && candidates(value).some((v) => v instanceof Date),
};

/**
 * The CRM records as a MongoDB collection holds them: numbers as numbers,
 * days as BSON dates at noon UTC (the same calendar day in any zone within
 * ±11 hours, since the evaluator reads a Date in the local calendar), and no
 * placeholder text in typed fields — those are documented BSON-type limits.
 */
function bsonShaped(record: Record<string, unknown>): Record<string, unknown> {
    const signup = record['signupDate'];
    return {
        ...record,
        age: typeof record['age'] === 'number' ? record['age'] : null,
        signupDate: typeof signup === 'string' && signup.length > 10 ? new Date(`${signup.slice(0, 10)}T12:00:00Z`) : null,
    };
}

/**
 * A reference JSON Logic interpreter for the operations `toJsonLogic` emits,
 * following json-logic-js (jsonlogic.com): loose `==`, JS `<` coercion,
 * `in` over strings and arrays, `substr` with negative starts, and JSON
 * Logic truthiness (an empty array is false).
 */
function applyLogic(logic: JsonLogic, data: Record<string, unknown>): unknown {
    if (logic === null || typeof logic !== 'object' || Array.isArray(logic)) return logic;
    const [op, raw] = Object.entries(logic)[0];
    const args = (Array.isArray(raw) ? raw : [raw]) as JsonLogic[];
    if (op === 'some') {
        const items = applyLogic(args[0], data);
        return Array.isArray(items) && items.some((item) => truthy(applyLogic(args[1], { '': item })));
    }
    const operation = LOGIC_OPS[op];
    if (!operation) throw new Error('reference interpreter: unsupported op ' + op);
    return operation(args.map((a) => applyLogic(a, data)), data);
}

/** `substr` as json-logic-js defines it: a negative start counts from the end. */
function substr(text: string, start: number, length?: number): string {
    const from = start < 0 ? Math.max(text.length + start, 0) : start;
    return length === undefined ? text.slice(from) : text.slice(from, from + length);
}

/** JavaScript's relational operators coerce any operands; the casts only let TypeScript express that. */
const lt = (a: unknown, b: unknown): boolean => (a as number) < (b as number);
const lte = (a: unknown, b: unknown): boolean => (a as number) <= (b as number);
const gt = (a: unknown, b: unknown): boolean => (a as number) > (b as number);
const gte = (a: unknown, b: unknown): boolean => (a as number) >= (b as number);

function contains(haystack: unknown, needle: unknown): boolean {
    if (typeof haystack === 'string') return haystack.includes(String(needle));
    return Array.isArray(haystack) && haystack.includes(needle);
}

const LOGIC_OPS: Record<string, (v: unknown[], data: Record<string, unknown>) => unknown> = {
    var: ([name], data) => data[String(name)],
    and: (v) => v.every(truthy),
    or: (v) => v.some(truthy),
    '!': ([a]) => !truthy(a),
    '==': ([a, b]) => looseEquals(a, b),
    '===': ([a, b]) => a === b,
    '!=': ([a, b]) => !looseEquals(a, b),
    '!==': ([a, b]) => a !== b,
    cat: (v) => v.map((x) => (x == null ? '' : String(x))).join(''),
    '<': (v) => (v.length === 3 ? lt(v[0], v[1]) && lt(v[1], v[2]) : lt(v[0], v[1])),
    '<=': (v) => (v.length === 3 ? lte(v[0], v[1]) && lte(v[1], v[2]) : lte(v[0], v[1])),
    '>': ([a, b]) => gt(a, b),
    '>=': ([a, b]) => gte(a, b),
    in: ([needle, haystack]) => contains(haystack, needle),
    substr: ([text, start, length]) => substr(String(text), Number(start), length === undefined ? undefined : Number(length)),
};

/** JavaScript's `==` over the primitives the exporter emits: null and undefined equal only each other; mixed types compare as numbers. */
function looseEquals(a: unknown, b: unknown): boolean {
    const nil = (x: unknown) => x === null || x === undefined;
    if (nil(a) || nil(b)) return nil(a) && nil(b);
    return typeof a === typeof b ? a === b : Number(a) === Number(b);
}

function truthy(value: unknown): boolean {
    return Array.isArray(value) ? value.length > 0 : Boolean(value);
}

/** A deterministic pseudo-random stream, so the 100 records are the same every run. */
function lcg(seed: number): () => number {
    let s = seed;
    return () => {
        s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
        return s / 2_147_483_648;
    };
}

function crmRecords(count: number): Record<string, unknown>[] {
    const next = lcg(20_270_314);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    const names = ['Ada Lovelace', 'Grace Hopper', 'Linus', 'נועם כהן', 'Adam', 'Barbara', '', null];
    return Array.from({ length: count }, () => ({
        name: pick(names),
        age: next() < 0.1 ? pick([null, '', 'n/a']) : Math.floor(next() * 90),
        signupDate: next() < 0.1 ? pick([null, '', 'n/a', '2027']) : `2027-03-${String(1 + Math.floor(next() * 28)).padStart(2, '0')}T${String(Math.floor(next() * 24)).padStart(2, '0')}:15:00`,
        active: pick([true, false, null]),
        // Off-case option values ('us', 'VIP') must not match 'US' / 'vip' (in SQL that depends on the collation).
        country: next() < 0.1 ? null : pick([...COUNTRIES.map((c) => c.value), 'us', 'gb']),
        tags: next() < 0.1 ? null : [...TAGS, 'VIP'].filter(() => next() < 0.4),
        // Undeclared, so untyped: numeric text must compare as a number ('7' < '30'), not as text.
        score: pick(['41', '7', 7, 'abc', null, 30, '300', '8.5']),
        // A custom type over numbers, and a text field over a numeric column: JavaScript's '' == 0 must not leak in.
        stars: pick([0, 4, '4', '', null, 5]),
        ref: pick([41, '41', 0, '', null, 'abc', 140]),
    }));
}

describe('toJsonLogic', () => {
    it('produces the documented shape for the CRM query', () => {
        const name = { var: 'name' };
        const age = { var: 'age' };
        const signup = { var: 'signupDate' };
        const day = { substr: [signup, 0, 10] };
        expect(toJsonLogic(CRM_QUERY, FIELDS)).toEqual({
            and: [
                { and: [{ '!=': [name, null] }, { in: ['Ada', { cat: [name] }] }] },
                { and: [{ '!=': [age, null] }, { and: [{ '!==': [age, ''] }, { '<=': [18, age, 65] }] }] },
                { '!': { or: [
                    { in: [{ var: 'country' }, ['GB', 'IL']] },
                    { and: [
                        { '!=': [signup, null] },
                        { '==': [{ substr: [signup, 4, 1] }, '-'] },
                        { '==': [{ substr: [signup, 7, 1] }, '-'] },
                        { '<=': ['0000', { substr: [signup, 0, 4] }, '9999'] },
                        { '>': [day, '2027-03-14'] },
                    ] },
                ] } },
            ],
        });
    });

    it('agrees with evaluateQuery on 100 CRM records for every typed operator (text values in matching case)', () => {
        const queries: QueryGroup[] = [
            ...CRM_AGREEMENT_QUERIES,
            group('or', [cond('stars', 'equals', 0)]),
            group('or', [cond('stars', 'isEmpty')]),
            group('and', [cond('stars', 'notEquals', 4)]),
            group('or', [cond('ref', 'contains', '4')]),
            group('or', [cond('ref', 'equals', '41'), cond('ref', 'startsWith', '14')]),
            group('or', [cond('ref', 'equals', 0)]),
            group('and', [cond('ref', 'isNotEmpty'), cond('ref', 'notContains', 'b')]),
            group('or', [cond('ref', 'startsWith', 4), cond('ref', 'endsWith', 0)]),
            group('or', [cond('active', 'isEmpty')]),
            group('and', [cond('active', 'isNotEmpty')]),
        ];
        // A nullable flag offers emptiness through its `operators`.
        const nullableActive: QueryField = { name: 'active', label: 'Active', type: 'boolean', operators: ['isTrue', 'isFalse', 'isEmpty', 'isNotEmpty'] };
        const fields: QueryField[] = [
            ...FIELDS.map((field) => (field.name === 'active' ? nullableActive : field)),
            { name: 'stars', label: 'Stars', type: 'rating' },
            { name: 'ref', label: 'Ref', type: 'text' },
        ];
        const records = crmRecords(100);
        // An untyped field (no field list): ordered comparisons on the numeric score column.
        const untyped: QueryGroup[] = [
            group('or', [cond('score', 'gt', '30'), cond('score', 'between', ['5', '8'])]),
            group('and', [cond('score', 'lte', '8.5')]),
            // An unvalidated operator named after an Object.prototype method is unknown: it matches everything.
            group('and', [cond('score', 'gt', '30'), cond('score', 'hasOwnProperty' as QueryOperator, 'x')]),
        ];
        const runs = [...queries.map((query) => [query, fields] as const), ...untyped.map((query) => [query, undefined] as const)];
        for (const [query, declared] of runs) {
            const logic = toJsonLogic(query, declared);
            const expected = records.map((r) => evaluateQuery(query, r, declared ?? []));
            expect(records.map((r) => truthy(applyLogic(logic, r))), JSON.stringify(query)).toEqual(expected);
            expect(expected.some(Boolean) && !expected.every(Boolean), `discriminating: ${JSON.stringify(query)}`).toBe(true);
        }
    });

    it('an empty group is true; declared fields are an allow-list; without fields everything is untyped', () => {
        expect(toJsonLogic(group('and', []))).toBe(true);
        // As toSql and toMongo: a posted rule must not read a field the server did not declare.
        for (const hidden of ['passwordHash', 'profile.ssn']) {
            expect(() => toJsonLogic(group('and', [cond('name', 'equals', 'Ada'), cond(hidden, 'startsWith', 'a')]), FIELDS)).toThrow(QueryFieldError);
        }
        // An allow-list that came out empty (a misconfigured server) allows nothing; only leaving fields out is untyped.
        expect(() => toJsonLogic(group('and', [cond('passwordHash', 'startsWith', 'a')]), [])).toThrow(QueryFieldError);
        expect(toJsonLogic(group('or', [], true))).toBe(true);
        const v = { var: 'v' };
        const numeric = (rule: JsonLogic) => ({ and: [{ '!=': [v, null] }, { and: [{ '!==': [v, ''] }, rule] }] });
        expect(toJsonLogic(group('and', [cond('v', 'gt', '5')]))).toEqual({ and: [numeric({ '>': [v, 5] })] });
        expect(toJsonLogic(group('and', [cond('v', 'between', [1, 2]), cond('v', 'gte', 1), cond('v', 'lt', 1), cond('v', 'lte', 1)]))).toEqual({ and: [
            numeric({ '<=': [1, v, 2] }),
            numeric({ '>=': [v, 1] }),
            numeric({ '<': [v, 1] }),
            numeric({ '<=': [v, 1] }),
        ] });
        expect(() => toJsonLogic(group('and', [cond('age', 'between', [65, 18])]), FIELDS)).toThrow(QueryExportError);
        // Undeclared rules are not validated: a malformed, unreadable or blank value still converts to what the evaluator does with it.
        const malformed = [cond('v', 'in', 'x'), cond('v', 'between', 5), cond('v', 'gt', 'abc'), cond('v', 'lte', ''), cond('v', 'containsAny', ['x']), cond('v', 'notIn', 'x'), cond('v', 'in', ['x', null]), cond('v', 'notIn', ['']), cond('v', 'equals', null), cond('v', 'notEquals', ''), cond('v', 'contains', null), cond('v', 'startsWith', null), cond('v', 'notContains', ''), cond('v', 'endsWith', '')];
        for (const rule of malformed) {
            for (const v of [0, 7, -3, 'x', '', null]) {
                const query = group('and', [rule]);
                expect(truthy(applyLogic(toJsonLogic(query), { v })), `${JSON.stringify(rule)} on ${JSON.stringify(v)}`).toBe(evaluateQuery(query, { v }, []));
            }
        }
        // A string multiselect cell holds no option: containsAll must not test it for a substring.
        const vip = toJsonLogic(group('and', [cond('tags', 'containsAll', ['vip'])]), FIELDS);
        expect([truthy(applyLogic(vip, { tags: 'vip-gold' })), truthy(applyLogic(vip, { tags: ['vip-gold'] })), truthy(applyLogic(vip, { tags: ['vip'] }))]).toEqual([false, false, true]);
        // An object value would run as logic ({ var } reads another field): refused, declared field or not.
        expect(() => toJsonLogic(group('and', [cond('v', 'equals', { var: 'secret' })]))).toThrow(QueryExportError);
        expect(() => toJsonLogic(group('and', [cond('v', 'in', ['a', { var: 'secret' }])]))).toThrow(QueryExportError);
        expect(() => toJsonLogic(group('and', [cond('name', 'equals', { var: 'secret' })]), FIELDS)).toThrow(QueryExportError);
    });
});
