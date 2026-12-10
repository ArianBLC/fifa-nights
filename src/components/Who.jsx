import React from 'react';
import { Link } from 'react-router-dom';
import { model } from '../data/model.js';
import { Avatar } from './ui.jsx';

/** Avatar + name; links to the player page when there is a profile (players who only exist in a live tournament get no link). */
export default function Who({ name, size = 24, right }) {
  const inner = right
    ? <><span>{name}</span><Avatar name={name} size={size} /></>
    : <><Avatar name={name} size={size} /><span>{name}</span></>;
  return model.allPlayers.includes(name)
    ? <Link to={`/players/${encodeURIComponent(name)}`} className="player">{inner}</Link>
    : <span className="player">{inner}</span>;
}
