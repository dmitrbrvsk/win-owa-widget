// Address book lookups beyond search: org chart and full contact profile. Pure builders/parsers.
export { type OrgHierarchy, orgHierarchyPayload, parseOrgHierarchy } from './people-org';
export {
    type PersonProfile,
    parsePersonProfile,
    parseResolveNamesContactJson,
    resolveNamesContactSoap,
} from './person-profile';
