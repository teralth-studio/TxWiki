const {startPasskeyServer}=require('./passkey-server.cjs');
const {registerPublicProfileRoutes,ensurePublicProfileSchema}=require('../../scripts/public-profiles');
const {preparePublicAssets}=require('../../scripts/public-scripts');
module.exports.startPublicProfileServer=async()=>{await preparePublicAssets();const fixture=await startPasskeyServer(undefined,(app,deps)=>registerPublicProfileRoutes(app,deps));await ensurePublicProfileSchema(fixture.pool);return fixture;};
