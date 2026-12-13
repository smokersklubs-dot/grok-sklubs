import test from "node:test";
import assert from "node:assert/strict";
import { localSocialAllowed,isLocalSocialMime,socialRemoteEnabled } from "../src/social-local-policy.js";
test("local Social Studio admits only existing local CRUD and private previews",()=>{
 for(const [m,p] of [["GET","/api/social/overview"],["GET","/social/posts/sp_a"],["POST","/social/posts"],["PUT","/social/posts/sp_a"],["DELETE","/social/campaigns/c_1"],["POST","/social/media"],["GET","/api/social/media/sm_a/preview"]])assert.equal(localSocialAllowed(m,p),true);
 for(const [m,p] of [["POST","/social/connect/postiz"],["GET","/social/oauth/callback"],["PUT","/social/apps/postiz"],["POST","/social/posts/sp_a/request-approval"],["POST","/social/posts/sp_a/approve"],["POST","/social/posts/sp_a/check/acc"],["POST","/social/posts/sp_a/metrics"],["DELETE","/social/posts/sp_a/remote/acc"],["DELETE","/social/accounts/acc"],["POST","/social/import-sm01"],["GET","/social-media/token/file"],["GET","/social/posts/../accounts"]])assert.equal(localSocialAllowed(m,p),false);
 assert.equal(isLocalSocialMime("image/png"),true);assert.equal(isLocalSocialMime("image/svg+xml"),false);assert.equal(isLocalSocialMime("text/html"),false);
});

test("remote execution remains disabled while local-only routes are enforced",()=>{
 assert.equal(socialRemoteEnabled(),false);
});
