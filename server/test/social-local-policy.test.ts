import test from "node:test";
import assert from "node:assert/strict";
import { localSocialAllowed,isLocalSocialMime,socialAgentToolsEnabled,socialAgentToolAllowed,socialRemoteEnabled,socialRemoteNetworks,remoteSocialAllowed } from "../src/social-local-policy.js";
test("local Social Studio admits only existing local CRUD and private previews",()=>{
 for(const [m,p] of [["GET","/api/social/overview"],["GET","/social/posts/sp_a"],["POST","/social/posts"],["PUT","/social/posts/sp_a"],["DELETE","/social/campaigns/c_1"],["POST","/social/media"],["GET","/api/social/media/sm_a/preview"]])assert.equal(localSocialAllowed(m,p),true);
 for(const [m,p] of [["POST","/social/connect/bluesky"],["GET","/social/oauth/callback"],["PUT","/social/apps/bluesky"],["POST","/social/posts/sp_a/request-approval"],["POST","/social/posts/sp_a/approve"],["POST","/social/posts/sp_a/check/acc"],["POST","/social/posts/sp_a/metrics"],["DELETE","/social/posts/sp_a/remote/acc"],["DELETE","/social/accounts/acc"],["POST","/social/import-sm01"],["GET","/social-media/token/file"],["GET","/social/posts/../accounts"]])assert.equal(localSocialAllowed(m,p),false);
 assert.equal(isLocalSocialMime("image/png"),true);assert.equal(isLocalSocialMime("image/svg+xml"),false);assert.equal(isLocalSocialMime("text/html"),false);
});

test("remote execution remains disabled while local-only routes are enforced",()=>{
 assert.equal(socialRemoteEnabled(),false);
});

test("remote publishing opens only on a closed qualification server, for the listed networks",()=>{
 assert.equal(socialRemoteEnabled({}),false);
 assert.equal(socialRemoteEnabled({SOCIAL_REMOTE_NETWORKS:""}),false);
 assert.equal(socialRemoteEnabled({SOCIAL_REMOTE_NETWORKS:"facebook",OPEN_SIGNUP:"1"}),true,"also on a public server once listed (owner decision 14 Dec 2026)");
 const env={SOCIAL_REMOTE_NETWORKS:" facebook , instagram_login,Bad Name "};
 assert.deepEqual(socialRemoteNetworks(env),["facebook","instagram_login"]);
 assert.equal(remoteSocialAllowed("PUT","/api/social/apps/facebook",env),true);
 assert.equal(remoteSocialAllowed("POST","/social/connect/instagram_login",env),true);
 assert.equal(remoteSocialAllowed("POST","/social/connect/linkedin",env),false);
 assert.equal(remoteSocialAllowed("POST","/social/posts/sp_a/approve",env),true);
 assert.equal(remoteSocialAllowed("GET","/social/posts/../accounts",env),false);
 assert.equal(remoteSocialAllowed("POST","/social/posts/sp_a/approve",{}),false);
});

test("local agent draft tools are independent from provider opt-in; approval request follows it",()=>{
 assert.equal(socialAgentToolsEnabled(),true);
 assert.equal(socialAgentToolAllowed("social_draft_create"),true);
 assert.equal(socialAgentToolAllowed("social_request_approval"),false);
 process.env.SOCIAL_REMOTE_NETWORKS="bluesky";
 try{assert.equal(socialAgentToolsEnabled(),true);assert.equal(socialAgentToolAllowed("social_request_approval"),true);}finally{delete process.env.SOCIAL_REMOTE_NETWORKS;}
 assert.equal(socialAgentToolsEnabled(),true);
 assert.equal(socialAgentToolAllowed("social_request_approval"),false);
});

test("SO15 signatures and feeds are local (they only make drafts); publishing stays closed",()=>{
 for(const [m,p] of [["GET","/social/signatures"],["POST","/social/signatures"],["PUT","/social/signatures/sg_a"],["DELETE","/social/signatures/sg_a"],["GET","/social/feeds"],["POST","/social/feeds"],["PUT","/social/feeds/fd_a"],["DELETE","/social/feeds/fd_a"],["POST","/social/feeds/fd_a/check"]])assert.equal(localSocialAllowed(m,"/api"+p),true,m+" "+p);
 for(const [m,p] of [["POST","/social/feeds/fd_a/publish"],["POST","/social/feeds/../posts/x/approve"],["POST","/social/posts/sp_a/approve"]])assert.equal(localSocialAllowed(m,"/api"+p),false,m+" "+p);
});

test("network switches use the native registry, including X and opt-in sandbox",()=>{
 for (const value of ["reseau_inconnu","fake_network,sandbox","constructor",""]) {
   const env={ SOCIAL_REMOTE_NETWORKS:value };
   assert.equal(socialRemoteEnabled(env),false);
   assert.equal(remoteSocialAllowed("POST","/social/posts/p/approve",env),false);
 }
 assert.deepEqual(socialRemoteNetworks({SOCIAL_REMOTE_NETWORKS:"x, facebook,unknown,x,sandbox"}), ["x","facebook"]);
 assert.deepEqual(socialRemoteNetworks({SOCIAL_REMOTE_NETWORKS:"sandbox",SOCIAL_SANDBOX:"1"}), ["sandbox"]);
});
