'use strict';

const icons = {
	anicraft: ['anicraft'],
	cadcraft: ['dxf', 'dwg'],
	designcraft: ['designcraft'],
	effectcraft: ['ecproj'],
	figcraft: ['figcraft'],
	filmcraft: ['fcproj'],
	lightcraft: ['lightcraft'],
	materialcraft: ['mcraft'],
	photocraft: ['pcraft'],
	soundcraft: ['scraft'],
	texturecraft: ['tcraft'],
	vectorcraft: ['vectorcraft']
};

module.exports = function addVSWorkIcons(theme) {
	for (const [name, extensions] of Object.entries(icons)) {
		const id = `_${name}`;
		theme.iconDefinitions[id] = { iconPath: `./artcraft/${name}.png` };
		for (const extension of extensions) {
			theme.fileExtensions[extension] = id;
		}
	}
	theme.iconDefinitions._powerpoint = { iconPath: './powerpoint.svg' };
	theme.fileExtensions.pptx = '_powerpoint';
};
