import { ratingBoxes } from '../ratingBoxes.js';
import { tracks } from './schema.js';

export const {settle,isTrack,updateTrack}=ratingBoxes(Object.fromEntries(tracks.map(key=>[key,key+'Boxes'])));
