// Fictional directory entries for `yarn dev:demo`: organization chart and contact profile.
import { type OrgHierarchy, type PersonProfile } from './owa/people';

const DEMO_PEOPLE: Array<{ name: string; email: string }> = [
    { name: 'Иван Иванов', email: 'i.ivanov@example.com' },
    { name: 'Иван Петров', email: 'ivan.petrov@example.com' },
    { name: 'Мария Соколова', email: 'm.sokolova@example.com' },
    { name: 'Алексей Петров', email: 'a.petrov@example.com' },
    { name: 'Никита Фролов', email: 'n.frolov@example.com' },
    { name: 'Ольга Васильева', email: 'o.vasilieva@example.com' },
    { name: 'Екатерина Белова', email: 'e.belova@example.com' },
    { name: 'Сергей Морозов', email: 's.morozov@example.com' },
    { name: 'Павел Никитин', email: 'p.nikitin@example.com' },
    { name: 'Анна Лебедева', email: 'a.lebedeva@example.com' },
    { name: 'Дмитрий Орлов', email: 'd.orlov@example.com' },
    { name: 'Игорь Иванченко', email: 'i.ivanchenko@example.com' },
];

export { DEMO_PEOPLE };

/** A fictional organization chart around the signed-in demo user. */
export function demoOrg(): OrgHierarchy {
    return {
        inDirectory: true,
        manager: {
            name: 'Дмитрий Орлов',
            email: 'd.orlov@example.com',
            title: 'Руководитель направления',
        },
        managementChain: [
            { name: 'Ольга Васильева', email: 'o.vasilieva@example.com', title: 'Директор' },
        ],
        peers: [
            {
                name: 'Мария Соколова',
                email: 'm.sokolova@example.com',
                title: 'Ведущий разработчик',
            },
            { name: 'Алексей Петров', email: 'a.petrov@example.com', title: 'Разработчик' },
        ],
        directReports: [
            { name: 'Никита Фролов', email: 'n.frolov@example.com', title: 'Разработчик' },
        ],
    };
}

/** A fictional address book profile for a demo email address. */
export function demoProfile(email: string): PersonProfile | undefined {
    const known = DEMO_PEOPLE.find((person) => person.email.toLowerCase() === email.toLowerCase());
    if (!known) return undefined;
    return {
        name: known.name,
        email: known.email,
        inDirectory: true,
        title: 'Сотрудник',
        department: 'Разработка',
        office: 'Москва',
        city: 'Москва',
        company: 'Example',
    };
}
