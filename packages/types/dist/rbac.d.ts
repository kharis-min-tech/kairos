import type { RoleScope } from './api';
export declare const FunctionalRole: {
    readonly BranchAdmin: "BranchAdmin";
    readonly BranchDataAdmin: "BranchDataAdmin";
    readonly FellowshipLeader: "FellowshipLeader";
    readonly DepartmentLeader: "DepartmentLeader";
    readonly DepartmentDeputy: "DepartmentDeputy";
    readonly SafeguardingLead: "SafeguardingLead";
    readonly NewBelieversMentor: "NewBelieversMentor";
    readonly NewBelieversTeacher: "NewBelieversTeacher";
};
export type FunctionalRole = (typeof FunctionalRole)[keyof typeof FunctionalRole];
export declare const Capability: {
    readonly BranchRead: "branch:read";
    readonly BranchWrite: "branch:write";
    readonly BranchRbac: "branch:rbac";
    readonly FellowshipRead: "fellowship:read";
    readonly FellowshipWrite: "fellowship:write";
    readonly DepartmentRead: "department:read";
    readonly DepartmentWrite: "department:write";
    readonly SafeguardingRead: "safeguarding:read";
    readonly SafeguardingWrite: "safeguarding:write";
    readonly SignupApprove: "signup:approve";
    readonly NewBelieversMentor: "newbelievers:mentor";
    readonly NewBelieversTeach: "newbelievers:teach";
};
export type Capability = (typeof Capability)[keyof typeof Capability];
export declare const RoleCapabilities: Record<FunctionalRole, readonly Capability[]>;
export declare const RoleScopeKind: Record<FunctionalRole, RoleScope['kind']>;
export interface Grant {
    role: FunctionalRole;
    scope: RoleScope;
    branchId: string;
}
//# sourceMappingURL=rbac.d.ts.map