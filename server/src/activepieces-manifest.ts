/** Pinned public source metadata only; no upstream code or package execution.
 * Each package.json and src/index.ts was retrieved as text from the exact
 * community path at this commit and hashed. The published npm package license
 * field was absent in all reviewed manifests: MIT follows the repository root
 * subject to its EE and third-party exclusions, not an artifact certification.
 */
export const ACTIVEPIECES_SOURCE_COMMIT="8bc913399f24547255fdbbb98893d1ecc4ef65b0";
export const ACTIVEPIECES_ROOT_LICENSE_SHA256="d490fc48488c4f5a721d354f0a5cce0972c7e3de768ac3e0c5851c3de79f3c9b";
const repository="https://github.com/activepieces/activepieces";
export const activepiecesSourceCatalog="https://www.activepieces.com/pieces";
export const activepiecesLicenseUrl=`${repository}/blob/${ACTIVEPIECES_SOURCE_COMMIT}/LICENSE`;
// slug, factual service name, package version, package manifest hash, entry file hash.
const pinned=[
 ["google-sheets","Google Sheets","0.21.11","8cd6a2deb40023822d062157d7d7ea644301c757d5494933a957c0c30791e894","41a7d8450c689cd3460adb85abaf923c060712c098d406cc2d19e6523715ee70"],
 ["gmail","Gmail","0.19.13","b9dd8aa38606af7d03295d1acd394bd5419f2c8ed484ce5fa265dc7e9a2f2c78","6f5f439ddf3fc054ca1100de9a8bcf87b109048d0cd064ade2a4a378eea0ab13"],
 ["google-drive","Google Drive","0.15.0","6a3400288a5595849feadd9739e9794984afec299d3ad2d5211dcbe804972d16","4e713347b0a5ae9f4a5c0083e6fa0a814a0a4b495c904564ae3ddc9fb98337c5"],
 ["google-calendar","Google Calendar","0.15.5","8b4e44fee22ce1d27d4828e0692f8bf0180169d184b1d2b98ab4f535498cf2f8","169d31618de3f41d0c1e84c9aa4645cc049105ab014ee18f6d2a740a4eeb638a"],
 ["google-docs","Google Docs","0.9.0","1a085d5d84f11369f1c56af6f957b4075b48d4325666aae6bca1424e568ffa46","dc9506423e0b621b2cd064a28d51b901d6e7a2227003568ed3b99e7dd6f82055"],
 ["slack","Slack","0.24.8","a52ceb003d37d20c66ca46f9543bba5a83cc8ff025139e1866a8b18347d03fd3","fb4b56c092cc180380d8efcf089eae333b05d49e16cc708370da668367fde2f5"],
 ["notion","Notion","0.10.2","3b0654c9d7323cbfcffcc3c0840e8efa67dec5a8c227cf434ac6bb9ebb0d4c4d","793fa0a8cd41813a98b116e6b00e73a882def1064f0a2576dfd651ff968619f7"],
 ["github","GitHub","0.12.6","fbb14822fa0895190d1ec7c9fdaec3962340d8a54b1efc8319d4e2ef362a81d4","78dbc818a782ca3289e12238f12ee9cda8bc33ddb3175206f2f30ad3e7ae2f20"],
 ["airtable","Airtable","0.11.2","2c8ca19b33741a6ac22e689bf37a7f5b7ef8feb17d4b8a878dd2c4bcd3f95593","d1c14cd1a79d0d796e205b35344f78c052818d69d2de6627a00efa222b784d23"],
 ["telegram-bot","Telegram Bot","0.9.7","169d83123da4d5486df99bee4689fbaa43ea7470e823b0e4dfc332b00ba65f72","188308faa272deaac0cccc79db656678716a446e55261ba0ddba5b0dc00149da"],
 ["discord","Discord","0.9.5","4cb75537f8e67f7f26aa51331100d0027f80de211b0a458b9f298d1cb74a441d","009af38dd4bc4373af191c63f583140d9868da5ab8c79994dc6deeda70ffab56"],
 ["wordpress","WordPress","0.9.8","6fbae2c584a4fd6921150656438ef96639e51967820f1e8d8386fb81a444a510","afd4a63f4a4aa7cf58cfb70cbf14f77bdae73af0fa9b7e0a6919e9ab9a60de33"],
 ["hubspot","HubSpot","0.16.3","64595de8ef0ab3e75d9b52a2f6358b1ce6264e4f62f2156542d898097ad357be","c08c76ab6727dcb6b75d5c76003bc9255bd4547553b271818128529fd6bb1b29"],
 ["linkedin","LinkedIn","0.6.8","b073ab7e8c171dd1496a6faa37afe84232821bd657563fdf14cb552bb8fbecaf","45bbbbe79e98268a01b089b31745fc21db94e614b8f9e999c6786e763daad9ab"],
 ["youtube","YouTube","0.10.0","0cb017a533d03f815db42ab6aad6ffd9fdf99c9696b75c51b0e124d5c4e6ae1e","0d595ac813497fcd6707147ab8d3106eaa4a8f9f6233362c591519f8ca5b0d4e"],
] as const;
export function activepiecesIndex(){
 const slugs=new Set<string>();return pinned.map(([slug,name,version,packageSha256,entrySha256])=>{
  if(slugs.has(slug)||!/^[-a-z0-9]+$/.test(slug)||!/^\d+\.\d+\.\d+$/.test(version)||![packageSha256,entrySha256].every(x=>/^[a-f0-9]{64}$/.test(x)))throw Error("Invalid Activepieces source manifest");slugs.add(slug);
  return {slug,name,version,packageName:`@activepieces/piece-${slug}`,sourceUrl:`${repository}/tree/${ACTIVEPIECES_SOURCE_COMMIT}/packages/pieces/community/${slug}`,packageSha256,entrySha256,license:"MIT-root-community" as const,qualification:"adaptation_required" as const,connectable:false as const,executionAvailable:false as const,providerCost:"not_verified" as const,...(slug==="wordpress"?{adaptedActions:[{id:"wordpress-read",operations:["GET /posts","GET /posts/{id}"],qualification:"adapted_local_fixture" as const,connectionState:"not_connected_via_catalog" as const,ownerSetupRequired:true as const}]}:{})};
 });
}
