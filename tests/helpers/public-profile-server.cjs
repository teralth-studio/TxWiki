const {startPasskeyServer}=require('./passkey-server.cjs');
const {registerPublicProfileRoutes,ensurePublicProfileSchema}=require('../../scripts/public-profiles');
module.exports.startPublicProfileServer=async(options={})=>{const fixture=await startPasskeyServer(undefined,(app,deps)=>registerPublicProfileRoutes(app,{...deps,...options}));await ensurePublicProfileSchema(fixture.pool);return fixture;};
