
      // Register FieldColour plugin for Blockly v11 compatibility
      if (typeof window.registerFieldColour === 'function') {
        window.registerFieldColour();
      } else if (typeof registerFieldColour === 'function') {
        registerFieldColour();
      }

      // Make FieldColour available as Blockly.FieldColour
      if (typeof window.FieldColour === 'function') {
        Blockly.FieldColour = window.FieldColour;
      }
    